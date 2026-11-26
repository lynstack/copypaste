import type { Command, Option } from "commander";

/** The shells `completion` writes a script for. */
export const SHELLS = ["bash", "zsh", "fish"] as const;
export type Shell = (typeof SHELLS)[number];

/** The names the CLI is run by, each completed alike: its package's `bin`, a short one beside. */
export const PROGRAM_NAMES = ["copypaste", "cpst"] as const;

/** An option as completion offers it: its flags, whether a value follows, and what it does. */
type OptionSpec = { short?: string; long?: string; takesValue: boolean; description: string };

/** A command as completion offers it, with its options and its own commands. */
type CommandSpec = {
  name: string;
  description: string;
  options: OptionSpec[];
  commands: CommandSpec[];
  /** The words its first argument takes, when they are a fixed few (a setting's key). */
  firstArgument: string[];
};

const optionSpec = (option: Option): OptionSpec => ({
  ...(option.short ? { short: option.short } : {}),
  ...(option.long ? { long: option.long } : {}),
  takesValue: option.required || option.optional,
  description: option.description,
});

/** `command` and its own, as commander holds them, the help each has included. */
function specOf(command: Command): CommandSpec {
  const help = command.createHelp();
  const [first] = command.registeredArguments;
  return {
    name: command.name(),
    description: command.description(),
    options: help.visibleOptions(command).map(optionSpec),
    commands: command.commands.map(specOf),
    firstArgument: first?.argChoices ?? [],
  };
}

const flagsOf = ({ options }: Pick<CommandSpec, "options">) =>
  options.flatMap(({ short, long }) => [short, long].filter((flag) => flag !== undefined));

/** A word list a shell's single quotes hold as it is: no quote of its own in it. */
const words = (list: readonly string[]) => list.join(" ");

/** The bash function that completes `program`; zsh runs it too, through bashcompinit. */
function bashScript(program: CommandSpec): string {
  const every = [program, ...program.commands, ...program.commands.flatMap((c) => c.commands)];
  const valueFlags = [
    ...new Set(
      every.flatMap((command) => flagsOf({ options: command.options.filter((o) => o.takesValue) })),
    ),
  ];
  const globals = words(flagsOf(program));
  // Every command has its own help: offered once beside its options.
  const globalsAfter = words(flagsOf(program).filter((flag) => flag !== "-h" && flag !== "--help"));
  const cases = program.commands.map((command) => {
    const subs = command.commands.map(
      (sub) =>
        `        ${sub.name}) options='${words(flagsOf(sub))}' arguments='${words(sub.firstArgument)}' ;;`,
    );
    return [
      `    ${command.name})`,
      `      options='${words(flagsOf(command))}' commands='${words(command.commands.map((c) => c.name))}'`,
      ...(subs.length > 0 ? ['      case "$sub" in', ...subs, "      esac"] : []),
      "      ;;",
    ].join("\n");
  });
  return `# Completion of ${PROGRAM_NAMES.join(", ")} for bash and zsh, which runs it through bashcompinit.
_copypaste() {
  local cur="\${COMP_WORDS[COMP_CWORD]}" prev="\${COMP_WORDS[COMP_CWORD-1]}"
  local command="" sub="" position=0 i word
  for ((i = 1; i < COMP_CWORD; i++)); do
    word="\${COMP_WORDS[i]}"
    case "$word" in
      ${valueFlags.join("|")}) ((i++)) ;;
      -*) ;;
      *)
        if [[ -z $command ]]; then command=$word
        elif [[ -z $sub ]]; then sub=$word; position=1
        else ((position++)); fi
        ;;
    esac
  done
  case "$prev" in
    -o|--output) COMPREPLY=($(compgen -d -- "$cur")); return ;;
    ${valueFlags.filter((flag) => flag !== "-o" && flag !== "--output").join("|")}) COMPREPLY=(); return ;;
  esac
  if [[ -z $command ]]; then
    COMPREPLY=($(compgen -W '${words(program.commands.map((c) => c.name))} ${globals}' -- "$cur"))
    return
  fi
  local options="" commands="" arguments=""
  case "$command" in
${cases.join("\n")}
  esac
  if [[ $cur == -* ]]; then
    COMPREPLY=($(compgen -W "$options ${globalsAfter}" -- "$cur"))
  elif [[ -n $commands && -z $sub ]]; then
    COMPREPLY=($(compgen -W "$commands" -- "$cur"))
  elif [[ -n $arguments && $position -eq 1 ]]; then
    COMPREPLY=($(compgen -W "$arguments" -- "$cur"))
  fi
}
complete -o default -F _copypaste ${PROGRAM_NAMES.join(" ")}
`;
}

/** `text` in fish's single quotes. */
const fishQuoted = (text: string) => `'${text.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;

/** fish's `complete` arguments for `option`. */
function fishOption({ short, long, takesValue, description }: OptionSpec): string {
  const flags = [
    short ? `-s ${short.slice(1)}` : "",
    long ? `-l ${long.slice(2)}` : "",
    takesValue ? "-r" : "",
  ];
  return [...flags.filter(Boolean), "-d", fishQuoted(description)].join(" ");
}

/** fish's completions of `program`. */
function fishScript(program: CommandSpec): string {
  const lines: string[] = [`# Completion of ${PROGRAM_NAMES.join(", ")} for fish.`];
  for (const name of PROGRAM_NAMES) {
    const complete = (condition: string, rest: string) =>
      lines.push(`complete -c ${name} -n ${fishQuoted(condition)} ${rest}`);
    for (const option of program.options) lines.push(`complete -c ${name} ${fishOption(option)}`);
    for (const command of program.commands) {
      complete(
        "__fish_use_subcommand",
        `-f -a ${command.name} -d ${fishQuoted(command.description)}`,
      );
      const inCommand = `__fish_seen_subcommand_from ${command.name}`;
      for (const option of command.options) complete(inCommand, fishOption(option));
      const subNames = command.commands.map((c) => c.name).join(" ");
      for (const sub of command.commands) {
        complete(
          `${inCommand}; and not __fish_seen_subcommand_from ${subNames}`,
          `-f -a ${sub.name} -d ${fishQuoted(sub.description)}`,
        );
        const inSub = `${inCommand}; and __fish_seen_subcommand_from ${sub.name}`;
        for (const option of sub.options) complete(inSub, fishOption(option));
        if (sub.firstArgument.length > 0)
          complete(inSub, `-f -a ${fishQuoted(words(sub.firstArgument))}`);
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

/** What lets zsh run the bash script: compinit, unless the zshrc ran it, then bashcompinit. */
const ZSH_PREAMBLE = `(( $+functions[compdef] )) || { autoload -U +X compinit && compinit }
autoload -U +X bashcompinit && bashcompinit
`;

/**
 * The script that completes the CLI's commands, options and settings' keys in `shell`, from
 * `program` as commander holds it, so it never lists what the CLI doesn't take.
 */
export function completionScript(shell: Shell, program: Command): string {
  const spec = specOf(program);
  switch (shell) {
    case "bash":
      return bashScript(spec);
    case "zsh":
      return `${ZSH_PREAMBLE}${bashScript(spec)}`;
    case "fish":
      return fishScript(spec);
  }
}
