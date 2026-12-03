// What a live-sync token says, shared by the server that signs it, the SQL policies on
// `realtime.messages` and CopyPaste's realtime server, which verifies it.

/**
 * The claim naming the channel a token may send and receive on, as those policies read it. A token
 * without it admits its events channel alone.
 */
export const CLIP_TOPIC_CLAIM = "clip_topic";

/** The claim naming the channel a token may only receive on: the server's events. */
export const CLIP_EVENTS_TOPIC_CLAIM = "clip_events_topic";

/**
 * The claim naming a clip's channel a token may only watch: hear its broadcasts, never its
 * presence, and send nothing there. A read-only link's, which follows the clip live unseen.
 */
export const CLIP_WATCH_TOPIC_CLAIM = "clip_watch_topic";

/**
 * The database role, and audience, of every live-sync token: Supabase's Realtime takes it on, and
 * `0008_live_sync.sql` grants it nothing but the clip channels.
 */
export const LIVE_SYNC_ROLE = "copypaste_live_sync";

/** The `iss` of every live-sync token; our realtime server accepts no other. */
export const REALTIME_TOKEN_ISSUER = "copypaste";

/**
 * The channels a token admits, as its claims name them: its own (`topic`), its events, and one it
 * may only watch (`watchTopic`). `topic` and `watchTopic` null: the events channel alone, for a
 * device that may follow what happens to the clip but neither read nor write it.
 */
export type TokenTopics = { topic: string | null; eventsTopic: string; watchTopic: string | null };

/** What a channel carries: its members' broadcasts, or their presence. */
export type ChannelExtension = "broadcast" | "presence";

/**
 * Whether a device holding a token for `topics` may hear `extension` on `topic`: anything on its
 * own channel or its clip's events channel, and only broadcasts on the channel it watches.
 * Restates the select policy on `realtime.messages`; the cases in `topic-cases.ts` run against
 * both.
 */
export const mayReceive = (topics: TokenTopics, topic: string, extension: ChannelExtension) =>
  topic === topics.topic ||
  topic === topics.eventsTopic ||
  (extension === "broadcast" && topic === topics.watchTopic);

/**
 * Whether a device holding a token for `topics` may send on `topic`, a broadcast or its presence:
 * only its own channel, never the events one. Restates the insert policy on `realtime.messages`.
 */
export const maySend = (topics: TokenTopics, topic: string) => topic === topics.topic;
