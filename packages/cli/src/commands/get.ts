import { READING_LINK_KINDS } from "@copypaste/core/access";
import type { Command } from "commander";
import { refusedHolder } from "../clip-target.ts";
import { readClip } from "../clips.ts";
import { shownFiles } from "../files.ts";
import { readByLink } from "../read-by-link.ts";
import { clipJson, openToSave, outputBurned } from "../reveal.ts";
import type { CommandContext } from "./context.ts";
import { savingOf, type SavingOptions, withSavingOptions } from "./saving-options.ts";

/**
 * `get <clip>`: writes a clip's text to stdout, revealing a burn-after-read one when agreed; a
 * read-only link's clip read through the link alone.
 */
export function addGet(program: Command, { io, onAny, json, result }: CommandContext) {
  withSavingOptions(
    program
      .command("get")
      .description("write a clip's text to standard output")
      .argument("<clip>", "the clip's name or link, or a read-only link of it")
      .option("--reveal", "show a burn-after-read clip without asking, which deletes it")
      .option("--copy", "copy the clip's text to the clipboard too"),
    "where a burn-after-read clip's files are saved as it is shown",
  ).action(async (arg: string, options: SavingOptions & { reveal?: boolean; copy?: boolean }) => {
    const named = onAny(arg);
    /** Copies the text when asked, once it is written, and a burned clip's files saved. */
    const copied = async (text: string) => {
      if (options.copy !== true) return;
      await io.desktop.copy(text);
      io.stderr("Copied the text.\n");
    };
    if (named.form === "holder") {
      if (!READING_LINK_KINDS.includes(named.kind)) throw refusedHolder(named.kind);
      const read = await readByLink(named.cli, named.kind, named);
      const files = json() ? await shownFiles(named.cli, read.clip, read.key) : [];
      // No name, which the link never gives; nothing burned, as a burning clip holds no link.
      const opened = { clip: { ...read.clip, burnAfterRead: false }, key: read.key, burned: false };
      result(
        clipJson({ slug: null, url: named.url }, opened, { ...read, files, saved: [] }),
        read.text,
      );
      return copied(read.text);
    }
    const { cli, form: _form, ...target } = named;
    const saving = savingOf(options);
    const opened = await openToSave(cli, target.slug, options.reveal === true, saving);
    if (opened.burned) return copied(await outputBurned(cli, target, opened, saving, json()));
    const { text } = await readClip(cli, opened.clip, opened.key);
    const files = json() ? await shownFiles(cli, opened.clip, opened.key) : [];
    result(clipJson(target, opened, { text, files, saved: [] }), text);
    await copied(text);
  });
}
