import { createHash, createHmac } from "node:crypto";
import { channelLinks } from "@copypaste/core/access";
import type { ChannelSubjectRow } from "@copypaste/db/rows";
// A realtime server admits a token only on its `clip_topic`, or to receive only, its
// `clip_events_topic` (Supabase's by RLS on `realtime.messages`). Topics belong to one clip as it
// was when granted, not to its name: a token taken while the name was free, or held another clip,
// never admits a clip made there later, nor one taken on a normal clip that clip once
// burn-after-read is turned on, nor one taken under another key of it (or while it was
// unencrypted), nor one taken while it held another set of read links: a device cut off by a new
// key, or a read link's holder once the link is turned off or replaced, hears nothing sent on the
// new channels, its token unexpired or not; the devices leave the old ones once they hear of the
// change (docs/architecture/live-sync.md).

/**
 * What the channels are of: a clip, as its row says (`channel_subject_of`: its read links split
 * them), or, with `clip` null, its free name.
 */
export type ChannelSubject = { slug: string; clip: ChannelSubjectRow | null };

/**
 * What a clip's channels are of, but its name: the clip, whether it burns, its key and its read
 * links, in a fixed order. A slug, a uuid and a key id (`KEY_ID_RE`) hold no ":", nor a uuid ",",
 * so no two subjects share a seed. A link's id is its creator's device's choice: a new id for
 * every link given (`crypto.randomUUID`, `newLink`) is what moves the channels when one replaces
 * another; a creator reusing an id turned off would keep them.
 */
function clipSeed(clip: NonNullable<ChannelSubject["clip"]>): string {
  const readLinks = channelLinks(clip.clip_links)
    .map((link) => link.link_id)
    .sort()
    .join(",");
  const burn = clip.burn_after_read ? "burn" : "open";
  return `clip:${clip.id}:${burn}:${clip.key_id ?? "plain"}:${readLinks}`;
}

/**
 * Names the channels of `clip` as they are (`ClipMeta.channel`), to its devices, which join them
 * again when it changes: a hash of what they are of but the clip's name, from which neither the
 * name nor the topics, keyed by the server's secret, can be found.
 */
export function channelMark(clip: NonNullable<ChannelSubject["clip"]>): string {
  return createHash("sha256").update(clipSeed(clip)).digest("hex").slice(0, 16);
}

/**
 * A clip's or a free name's channels: one to send and receive on, one for the server's events,
 * and one for its notices (`noticeOf`) to a device proving none of an encrypted clip's key, which
 * tells nothing of burning nor of the key: the same for a clip burning or not, under any key.
 */
export type ClipTopics = { topic: string; eventsTopic: string; noticeTopic: string };

/**
 * The channels of a clip or a free name. Keyed with `topicSecret`, the server's, so the clip name
 * never appears in Realtime traffic and can't be found from a topic by trying names. Only the
 * server sends on the events topic (saves, settings, deletion), so no device can forge what it
 * says.
 */
export function clipTopics({ slug, clip }: ChannelSubject, topicSecret: string): ClipTopics {
  const seed = clip === null ? `free:${slug}` : `${clipSeed(clip)}:${slug}`;
  const keyed = (part: string) =>
    createHmac("sha256", topicSecret).update(part).digest("hex").slice(0, 40);
  const noticeSeed = clip === null ? `free:${slug}` : `clip:${clip.id}:${slug}`;
  return {
    topic: `clip-${keyed(seed)}`,
    eventsTopic: `clip-events-${keyed(`events:${seed}`)}`,
    noticeTopic: `clip-events-${keyed(`notice:${noticeSeed}`)}`,
  };
}
