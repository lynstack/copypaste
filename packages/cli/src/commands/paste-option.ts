import type { Command } from "commander";

/** The option of taking a command's text from the clipboard. */
export type PasteOption = { paste?: boolean };

/** Adds the option of taking the text from the clipboard, in place of a file or stdin. */
export const withPasteOption = (command: Command): Command =>
  command.option("--paste", "take the text from the clipboard");
