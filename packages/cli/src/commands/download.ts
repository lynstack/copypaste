import type { Command } from "commander";
import { downloadFiles } from "../files.ts";
import { openToSave, outputBurned } from "../reveal.ts";
import type { CommandContext } from "./context.ts";
import { savingOf, type SavingOptions, withSavingOptions } from "./saving-options.ts";

/** `download <clip> [names...]`: saves a clip's files, all of a burn-after-read one as it burns. */
export function addDownload(program: Command, { io, on, json, result }: CommandContext) {
  withSavingOptions(
    program
      .command("download")
      .description("save a clip's files (a burn-after-read one's text too, as it is deleted)")
      .argument("<clip>", "the clip's name or link")
      .argument("[names...]", "the files to save (default: all)")
      .option("--reveal", "open a burn-after-read clip without asking, which deletes it"),
    "where to save them",
  ).action(async (arg: string, names: string[], options: SavingOptions & { reveal?: boolean }) => {
    const { cli, ...target } = on(arg);
    const saving = savingOf(options);
    const opened = await openToSave(cli, target.slug, options.reveal === true, saving);
    if (opened.burned) {
      if (names.length > 0) io.stderr("The clip is deleted as it is shown: saving every file.\n");
      await outputBurned(cli, target, opened, saving, json());
      return;
    }
    const saved = await downloadFiles(cli, opened, names, saving);
    if (json()) result({ slug: target.slug, saved }, "");
  });
}
