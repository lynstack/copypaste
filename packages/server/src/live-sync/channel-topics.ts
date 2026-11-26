import { createHmac } from "node:crypto";
import type { TokenTopics } from "@copypaste/protocol/claims";

// A realtime server admits a token only on its `clip_topic`, or to receive only, its
// `clip_events_topic` (Supabase's by RLS on `realtime.messages`). Topics belong to one clip as it
// was when granted, not to its name: a token taken while the name was free, or held another clip,
// never admits a clip made there later, nor one taken on a normal clip that clip once
// burn-after-read is turned on.

/** What the channels are of: a clip, as its row says, or, with `clip` null, its free name. */
export type ChannelSubject = {
  slug: string;
  clip: { id: string; burn_after_read: boolean } | null;
};

/** The topics a token admits: one to send and receive on, one to receive the server's events. */
export type ClipTopics = TokenTopics;

/**
 * The channels of a clip or a free name. Keyed with `topicSecret`, the server's, so the clip name
 * never appears in Realtime traffic and can't be found from a topic by trying names. Only the
 * server sends on the events topic (saves, settings, deletion), so no device can forge what it
 * says.
 */
export function clipTopics({ slug, clip }: ChannelSubject, topicSecret: string): ClipTopics {
  // A slug and a uuid hold no ":", so no two subjects share a seed.
  const seed =
    clip === null
      ? `free:${slug}`
      : `clip:${clip.id}:${clip.burn_after_read ? "burn" : "open"}:${slug}`;
  const keyed = (part: string) =>
    createHmac("sha256", topicSecret).update(part).digest("hex").slice(0, 40);
  return { topic: `clip-${keyed(seed)}`, eventsTopic: `clip-events-${keyed(`events:${seed}`)}` };
}
