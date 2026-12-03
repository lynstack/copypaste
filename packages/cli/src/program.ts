import { Command, CommanderError } from "commander";
import { EXIT_CODES, failureOf } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";
import { anyTarget, type ClipTarget, clipTarget, clipUrl, holderUrl } from "./clip-target.ts";
import { addAppend } from "./commands/append.ts";
import { addCompletion } from "./commands/completion.ts";
import { addConfig } from "./commands/config.ts";
import type { CliDeps, CommandContext, OnClip } from "./commands/context.ts";
import { addDownload } from "./commands/download.ts";
import { addFiles } from "./commands/files.ts";
import { addGet } from "./commands/get.ts";
import { addOpen } from "./commands/open.ts";
import { addPut } from "./commands/put.ts";
import { addRm } from "./commands/rm.ts";
import { addSend } from "./commands/send.ts";
import { addUpload } from "./commands/upload.ts";
import { addWatch } from "./commands/watch.ts";
import { HELP_AFTER } from "./help.ts";
import { CLI_VERSION } from "./version.ts";

/** Every command, by name, in the order the help lists them. */
const COMMANDS = {
  get: addGet,
  put: addPut,
  append: addAppend,
  send: addSend,
  rm: addRm,
  files: addFiles,
  upload: addUpload,
  download: addDownload,
  watch: addWatch,
  open: addOpen,
  config: addConfig,
  completion: addCompletion,
} as const;

/** The name of every command. */
export const COMMAND_NAMES = Object.keys(COMMANDS) as (keyof typeof COMMANDS)[];

/**
 * Runs the CLI on `argv` (the process's: the node binary and script first), with `io` and `deps`.
 * Resolves with the exit code: 0 done, else `EXIT_CODES` by the failure's kind, said on stderr.
 */
export async function runCli(argv: readonly string[], io: CliIo, deps: CliDeps): Promise<number> {
  // Known before commander parses, which a usage error stops before options are read; past "--"
  // every word is an argument, such as a file named "--json".
  const endOfOptions = argv.indexOf("--");
  const wantsJson = (endOfOptions === -1 ? argv : argv.slice(0, endOfOptions)).includes("--json");
  const program = new Command("copypaste")
    .description("Paste text and files at a name, and open them on another device.")
    .option(
      "-s, --server <url>",
      "the CopyPaste site (default: a link's, COPYPASTE_URL, or config)",
    )
    .option("--json", "write results, and failures, as JSON")
    .option("--no-input", "ask nothing, even at a terminal (for scripts and agents)")
    .version(CLI_VERSION, "-V, --version", "print the version")
    .addHelpText("after", HELP_AFTER)
    .exitOverride()
    .configureOutput({
      writeOut: io.stdout,
      // With --json, a usage error is said as JSON below, not in commander's words.
      writeErr: (text) => void (wantsJson ? null : io.stderr(text)),
    });

  type Globals = { server?: string; json?: boolean; input: boolean };
  const globals = () => program.opts<Globals>();
  const json = () => globals().json === true;
  /** The CLI on `server`, asking only at a terminal, and only when allowed to. */
  const cliOn = (server: string) =>
    deps.connect(server, { ...io, interactive: io.interactive && globals().input });
  /** The clip `target` names, with its link, and the CLI on its site holding its link's secret. */
  const onNamed = (target: ClipTarget): OnClip => ({
    ...target,
    url: clipUrl(target),
    cli: { ...cliOn(target.server), linkSecret: target.secret },
  });
  const context: CommandContext = {
    io,
    deps,
    json,
    on: (arg) => onNamed(clipTarget(arg, globals().server, io.env)),
    onAny(arg) {
      const target = anyTarget(arg, globals().server, io.env);
      if (target.form === "named") return { form: "named", ...onNamed(target) };
      return { ...target, url: holderUrl(target), cli: cliOn(target.server) };
    },
    result: (value, text) => io.stdout(json() ? `${JSON.stringify(value)}\n` : text),
  };
  for (const add of Object.values(COMMANDS)) add(program, context);

  try {
    await program.parseAsync([...argv]);
    return 0;
  } catch (err) {
    // Help and the version end it too, as done; any other of commander's is a usage error.
    if (err instanceof CommanderError) {
      if (err.exitCode === 0) return 0;
      // No command: the help, which --json kept back with commander's other words.
      if (err.code === "commander.help") {
        if (wantsJson) io.stderr(program.helpInformation());
        return EXIT_CODES.usage;
      }
      const message = err.message.replace(/^error: /, "");
      if (wantsJson)
        io.stderr(`${JSON.stringify({ error: { kind: "usage", code: err.code, message } })}\n`);
      return EXIT_CODES.usage;
    }
    const failure = failureOf(err);
    io.stderr(
      json() ? `${JSON.stringify({ error: failure })}\n` : `copypaste: ${failure.message}\n`,
    );
    return EXIT_CODES[failure.kind];
  }
}
