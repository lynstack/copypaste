// What a live-sync token says, shared by the server that signs it, the SQL policies on
// `realtime.messages` and CopyPaste's realtime server, which verifies it.

/** The claim naming the channel a token may send and receive on, as those policies read it. */
export const CLIP_TOPIC_CLAIM = "clip_topic";

/** The claim naming the channel a token may only receive on: the server's events. */
export const CLIP_EVENTS_TOPIC_CLAIM = "clip_events_topic";

/**
 * The database role, and audience, of every live-sync token: Supabase's Realtime takes it on, and
 * `0008_live_sync.sql` grants it nothing but the clip channels.
 */
export const LIVE_SYNC_ROLE = "copypaste_live_sync";

/** The `iss` of every live-sync token; our realtime server accepts no other. */
export const REALTIME_TOKEN_ISSUER = "copypaste";

/** The channels a token admits, as its claims name them. */
export type TokenTopics = { topic: string; eventsTopic: string };

/**
 * Whether a device holding a token for `topics` may hear `topic`: its own channel, or its clip's
 * events channel. Restates the select policy on `realtime.messages`; the cases in
 * `topic-cases.ts` run against both.
 */
export const mayReceive = (topics: TokenTopics, topic: string) =>
  topic === topics.topic || topic === topics.eventsTopic;

/**
 * Whether a device holding a token for `topics` may send on `topic`, a broadcast or its presence:
 * only its own channel, never the events one. Restates the insert policy on `realtime.messages`.
 */
export const maySend = (topics: TokenTopics, topic: string) => topic === topics.topic;
