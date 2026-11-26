import type { Command } from "commander";
import { readClip } from "../clips.ts";
import { shownFiles } from "../files.ts";
import { clipJson, openToSave, outputBurned } from "../reveal.ts";
import type { CommandContext } from "./context.ts";
import { savingOf, type SavingOptions, withSavingOptions } from "./saving-options.ts";

/** `get <clip>`: writes a clip's text to stdout, revealing a burn-after-read one when agreed. */
export function addGet(program: Command, { io, on, json, result }: CommandContext) {
  withSavingOptions(
    program
      .command("get")
      .description("write a clip's text to standard output")
      .argument("<clip>", "the clip's name or link")
      .option("--reveal", "show a burn-after-read clip without asking, which deletes it")
      .option("--copy", "copy the clip's text to the clipboard too"),
    "where a burn-after-read clip's files are saved as it is shown",
  ).action(async (arg: string, options: SavingOptions & { reveal?: boolean; copy?: boolean }) => {
    const { cli, ...target } = on(arg);
    const saving = savingOf(options);
    /** Copies the text when asked, once it is written, and a burned clip's files saved. */
    const copied = async (text: string) => {
      if (options.copy !== true) return;
      await io.desktop.copy(text);
      io.stderr("Copied the text.\n");
    };
    const opened = await openToSave(cli, target.slug, options.reveal === true, saving);
    if (opened.burned) return copied(await outputBurned(cli, target, opened, saving, json()));
    const { text } = await readClip(cli, opened.clip, opened.key);
    const files = json() ? await shownFiles(cli, opened.clip, opened.key) : [];
    result(clipJson(target, opened, { text, files, saved: [] }), text);
    await copied(text);
  });
}
