import { Argument, type Command } from "commander";
import { completionScript, type Shell, SHELLS } from "../completion.ts";
import type { CommandContext } from "./context.ts";

/** `completion <shell>`: writes the script that completes the CLI's words in `shell`. */
export function addCompletion(program: Command, { io }: CommandContext) {
  program
    .command("completion")
    .description("write the script that completes commands in your shell")
    .addArgument(new Argument("<shell>", SHELLS.join(", ")).choices(SHELLS))
    .addHelpText(
      "after",
      `
Load it in your shell's startup file:
  bash  source <(copypaste completion bash)    in ~/.bashrc
  zsh   source <(copypaste completion zsh)     in ~/.zshrc
  fish  copypaste completion fish | source     in ~/.config/fish/config.fish`,
    )
    .action((shell: Shell) => io.stdout(completionScript(shell, program)));
}
