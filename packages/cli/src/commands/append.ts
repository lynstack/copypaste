import type { Command } from "commander";
import { textFrom } from "../text-input.ts";
import { appendText } from "../writes.ts";
import type { CommandContext } from "./context.ts";
import {
  linkOf,
  newClipOf,
  type NewClipOptions,
  noteExisting,
  withNewClipOptions,
  withPassphraseFirst,
} from "./new-clip-options.ts";
import { type PasteOption, withPasteOption } from "./paste-option.ts";
import { shareLink, type ShareOptions, withShareOptions } from "./share-options.ts";
import { onTextClip } from "./text-clip-arg.ts";

type AppendOptions = NewClipOptions & ShareOptions & PasteOption;

/** `append <clip> [file]`: adds text at the end of a clip, making it if needed. */
export function addAppend(program: Command, { io, on, result }: CommandContext) {
  withPasteOption(
    withShareOptions(
      withNewClipOptions(
        program
          .command("append")
          .description("add text at the end of a clip, making it if needed")
          .argument("<clip>", "the clip's name or link")
          .argument("[file]", "where the text is (default: standard input)"),
      ),
    ),
  ).action(async (arg: string, file: string | undefined, options: AppendOptions) => {
    const onClip = onTextClip(on, arg, "append");
    const { slug } = onClip;
    const cli = await withPassphraseFirst(onClip.cli, slug, options);
    const text = await textFrom(io, file, options);
    const newClip = newClipOf(options);
    const created = await appendText(cli, slug, text, newClip);
    noteExisting(io, options, created);
    const url = linkOf(onClip, newClip, created);
    // Written first: a copy that fails after loses no link.
    result({ slug, url, created }, `${url}\n`);
    await shareLink(io, url, options);
  });
}
