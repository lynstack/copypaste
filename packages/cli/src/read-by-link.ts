import type { LinkKind } from "@copypaste/core/access";
import type { HeldLink } from "@copypaste/core/clip-link";
import type { LinkedClip } from "@copypaste/protocol/api";
import { type Cli, type ContentKey, readClip, wrongKey } from "./clips.ts";

/**
 * A clip as a link whose holder reads the text reads it: the clip, its text, and the key its files
 * open under (null: unencrypted).
 */
export type ReadByLink = { clip: LinkedClip; text: string; key: ContentKey | null };

/**
 * The key the link `held` reads `clip` under: the content key its read slot wraps, opened by the
 * link (null: unencrypted). Throws the link's wrong-key refusal when the slot doesn't open, or
 * when the clip isn't encrypted as the link says: nothing the site hands over as written is read
 * as an encrypted clip's text.
 */
async function readKeyOf(cli: Cli, held: HeldLink, clip: LinkedClip): Promise<ContentKey | null> {
  try {
    const key = await cli.linkKeys.readKeyOf(held, clip);
    return key && { ...key, opener: { kind: "link" } };
  } catch {
    throw wrongKey("link");
  }
}

/**
 * The clip the link of `kind` (one of `READING_LINK_KINDS`) carrying `held` leads to
 * (`GET /api/clip/by-link`, naming the link alone, never the clip's name, which its holder never
 * learns), and its text opened under the key its link reads it with. Throws the site's `linkGone`
 * refusal for a link that leads to no clip, and the link's wrong-key refusal for a clip it doesn't
 * open or that isn't encrypted as it says.
 */
export async function readByLink(cli: Cli, kind: LinkKind, held: HeldLink): Promise<ReadByLink> {
  const link = await cli.linkKeys.holderLinkOf(kind, held.secret);
  const { clip } = await cli.api.byLink.get(link);
  const key = await readKeyOf(cli, held, clip);
  const { text } = await readClip(cli, clip, key);
  return { clip, text, key };
}
