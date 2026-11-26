import type { Command } from "commander";
import { uploadFiles } from "../files.ts";
import type { CommandContext } from "./context.ts";
import {
  linkOf,
  newClipOf,
  type NewClipOptions,
  noteExisting,
  withNewClipOptions,
} from "./new-clip-options.ts";
import { shareLink, type ShareOptions, withShareOptions } from "./share-options.ts";

/** `upload <clip> <files...>`: attaches files to a clip, making it if needed. */
export function addUpload(program: Command, { io, on, result }: CommandContext) {
  withShareOptions(
    withNewClipOptions(
      program
        .command("upload")
        .description("attach files to a clip, making it if needed")
        .argument("<clip>", "the clip's name or link")
        .argument("<files...>", "the files to attach"),
    ),
  ).action(async (arg: string, files: string[], options: NewClipOptions & ShareOptions) => {
    const onClip = on(arg);
    const { cli, slug } = onClip;
    const attached: string[] = [];
    const newClip = newClipOf(options);
    const uploaded = await uploadFiles(cli, slug, files, newClip, (name) =>
      attached.push(name),
    ).catch((err: unknown) => {
      // Those attached stay attached: a script is told which, beside the failure.
      if (attached.length > 0) result({ slug, url: onClip.url, attached }, "");
      throw err;
    });
    noteExisting(io, options, uploaded.created);
    const url = linkOf(onClip, newClip, uploaded.created);
    // Written first: a copy that fails after loses no link.
    result({ slug, url, attached: uploaded.attached, created: uploaded.created }, `${url}\n`);
    await shareLink(io, url, options);
  });
}
