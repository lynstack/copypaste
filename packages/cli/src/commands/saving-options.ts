import type { Command } from "commander";
import type { Saving } from "../reveal.ts";

/** The options of where a command saves files. */
export type SavingOptions = { output: string; force?: boolean };

/** Adds the options of where a command saves files, and whether over files already there. */
export function withSavingOptions(command: Command, output: string): Command {
  return command
    .option("-o, --output <folder>", output, ".")
    .option("-f, --force", "write over files already there");
}

/** Where a command saves files, from its options. */
export const savingOf = (options: SavingOptions): Saving => ({
  folder: options.output,
  overwrite: options.force === true,
});
