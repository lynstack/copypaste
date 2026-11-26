import { generateMemorableSlug } from "@copypaste/core/slug";
import type { Command } from "commander";
import { CliError } from "../cli-error.ts";
import { clipUrl } from "../clip-target.ts";
import { textFrom } from "../text-input.ts";
import { assertFits, createClip, putText } from "../writes.ts";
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

/** How many fresh names `put` without one tries while each is taken. */
export const MAX_FRESH_NAMES = 3;

type PutOptions = NewClipOptions & ShareOptions & PasteOption;

/** `put [clip] [file]`: puts text in a clip in place of what it holds, or in a new one. */
export function addPut(program: Command, context: CommandContext) {
  const { io, result } = context;
  withPasteOption(
    withShareOptions(
      withNewClipOptions(
        program
          .command("put")
          .description("put text in a clip in place of what it holds, making it if needed")
          .argument("[clip]", "the clip's name or link (default: a new random name)")
          .argument("[file]", "where the text is (default: standard input)"),
      ),
    ),
  ).action(async (arg: string | undefined, file: string | undefined, options: PutOptions) => {
    const put = arg === undefined ? putNew : putNamed;
    const { slug, url, created } = await put(context, arg ?? "", file, options);
    // Written first: a copy that fails after loses no link.
    result({ slug, url, created }, `${url}\n`);
    await shareLink(io, url, options);
  });
}

/** What a put did: the clip's name and link, and whether it made the clip. */
type Put = { slug: string; url: string; created: boolean };

/** Puts the text in the clip `arg` names, making it if the name is free. */
async function putNamed(
  { io, on }: CommandContext,
  arg: string,
  file: string | undefined,
  options: PutOptions,
): Promise<Put> {
  const { slug, url, ...target } = onTextClip(on, arg, "put");
  const cli = await withPassphraseFirst(target.cli, slug, options);
  const text = await textFrom(io, file, options);
  const newClip = newClipOf(options);
  const created = await putText(cli, slug, text, newClip);
  noteExisting(io, options, created);
  return { slug, url: linkOf({ ...target, slug, url }, newClip, created), created };
}

/** Puts the text in a new clip, under the first of `MAX_FRESH_NAMES` fresh names that is free. */
async function putNew(
  { io, on }: CommandContext,
  _arg: string,
  file: string | undefined,
  options: PutOptions,
): Promise<Put> {
  // One CLI on the site for every name tried: its limits and passphrase are had once.
  const site = on(generateMemorableSlug());
  const cli = await withPassphraseFirst(site.cli, null, options);
  // Asked before the text is typed, which ends standard input: a locked site's password first.
  await cli.limits();
  const text = await textFrom(io, file, options);
  await assertFits(cli, text);
  const newClip = newClipOf(options);
  for (let tries = 0; tries < MAX_FRESH_NAMES; tries++) {
    const slug = tries === 0 ? site.slug : generateMemorableSlug();
    if (await createClip(cli, slug, text, newClip)) {
      return {
        slug,
        url: clipUrl({ server: site.server, slug, secret: newClip.linkSecret }),
        created: true,
      };
    }
  }
  throw new CliError("failed", "Couldn't find a free name. Try again.");
}
