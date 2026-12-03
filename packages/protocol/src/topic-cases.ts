import type { LinkKind } from "@copypaste/core/access";

/** The channel claims a case's token carries, each left out when undefined. */
export type CaseClaims = { topic?: string; eventsTopic?: string; watchTopic?: string };

/**
 * Which channels a live-sync token admits, as one table both ends run: the policies on
 * `realtime.messages` (packages/db/integration/supabase-roles.integration.ts, on the local
 * Supabase) and our realtime server's rule (`mayReceive`, `maySend`). A change to either fails
 * until the other agrees. `claims` null: a token with neither claim.
 */
export type TopicCase = {
  name: string;
  claims: CaseClaims | null;
  topic: string;
  /**
   * "receive": joins and hears the broadcasts sent there; "hearPresence": hears its members'
   * presence there; "send": a broadcast or presence there.
   */
  act: "receive" | "hearPresence" | "send";
  admitted: boolean;
};

const BOTH = { topic: "clip-a", eventsTopic: "clip-events-a" };
// A token for a device that may follow the clip but neither read nor write it.
const EVENTS_ONLY = { eventsTopic: "clip-events-a" };
// A token for a device that may follow the clip's text live, unseen: a read-only link's.
const WATCH = { watchTopic: "clip-a", eventsTopic: "clip-events-a" };

export const TOPIC_CASES: TopicCase[] = [
  { name: "its channel, to hear", claims: BOTH, topic: "clip-a", act: "receive", admitted: true },
  { name: "its channel, to send", claims: BOTH, topic: "clip-a", act: "send", admitted: true },
  {
    name: "its channel's presence, to hear",
    claims: BOTH,
    topic: "clip-a",
    act: "hearPresence",
    admitted: true,
  },
  {
    name: "the channel it watches, to hear",
    claims: WATCH,
    topic: "clip-a",
    act: "receive",
    admitted: true,
  },
  {
    name: "the channel it watches, its presence",
    claims: WATCH,
    topic: "clip-a",
    act: "hearPresence",
    admitted: false,
  },
  {
    name: "the channel it watches, to send",
    claims: WATCH,
    topic: "clip-a",
    act: "send",
    admitted: false,
  },
  {
    name: "its events channel, watching its clip's, to hear",
    claims: WATCH,
    topic: "clip-events-a",
    act: "receive",
    admitted: true,
  },
  {
    name: "another clip's channel, watching one, to hear",
    claims: { watchTopic: "clip-b", eventsTopic: "clip-events-b" },
    topic: "clip-a",
    act: "receive",
    admitted: false,
  },
  {
    name: "its events channel, to hear",
    claims: BOTH,
    topic: "clip-events-a",
    act: "receive",
    admitted: true,
  },
  {
    name: "its events channel, to send",
    claims: BOTH,
    topic: "clip-events-a",
    act: "send",
    admitted: false,
  },
  {
    name: "its events channel alone, to hear",
    claims: EVENTS_ONLY,
    topic: "clip-events-a",
    act: "receive",
    admitted: true,
  },
  {
    name: "its events channel alone, to send",
    claims: EVENTS_ONLY,
    topic: "clip-events-a",
    act: "send",
    admitted: false,
  },
  {
    name: "the clip's channel, with its events channel alone, to hear",
    claims: EVENTS_ONLY,
    topic: "clip-a",
    act: "receive",
    admitted: false,
  },
  {
    name: "the clip's channel, with its events channel alone, to send",
    claims: EVENTS_ONLY,
    topic: "clip-a",
    act: "send",
    admitted: false,
  },
  {
    name: "another clip's channel, to send",
    claims: { topic: "clip-b" },
    topic: "clip-a",
    act: "send",
    admitted: false,
  },
  {
    name: "another clip's events channel, to hear",
    claims: { topic: "clip-b", eventsTopic: "clip-events-b" },
    topic: "clip-events-a",
    act: "receive",
    admitted: false,
  },
  {
    name: "a channel, with no claims, to send",
    claims: null,
    topic: "clip-a",
    act: "send",
    admitted: false,
  },
  {
    name: "an events channel, with no claims, to hear",
    claims: null,
    topic: "clip-events-a",
    act: "receive",
    admitted: false,
  },
];

/** A link a channel case's clip holds: which one, by a label of the case's own, and its kind. */
export type SubjectLink = { id: "a" | "b" | "w"; kind: LinkKind };

/**
 * A clip under a name, as the channel cases name it: which one, whether it burns, its key, and
 * the links it holds, in the order given.
 */
export type SubjectClip = {
  /** The first clip under the name, or the one made there after it was deleted. */
  made: "first" | "again";
  burnAfterRead: boolean;
  /** Its key's id; null while unencrypted. */
  keyId: string | null;
  links: SubjectLink[];
};

const READ_A: SubjectLink = { id: "a", kind: "read" };
const READ_B: SubjectLink = { id: "b", kind: "read" };
const WRITE_LINK: SubjectLink = { id: "w", kind: "write" };

/**
 * Which channels each clip or free name has, as one table both run: the server's topics
 * (`clipTopics`) and the page's test double of them (`channelOf`, `noticeChannelOf`). Subjects of
 * one `channel` label share their channel and events, of one `notice` label their notices; any
 * two of different labels share none. `clip` null: the free name. A clip's read links split its
 * channels, so turning one off or replacing it cuts off every device that held it, whatever its
 * token; its write links, which hear nothing, don't.
 */
export const CHANNEL_SUBJECT_CASES: {
  name: string;
  clip: SubjectClip | null;
  channel: string;
  notice: string;
}[] = [
  { name: "the free name", clip: null, channel: "free", notice: "free" },
  {
    name: "a plain clip",
    clip: { made: "first", burnAfterRead: false, keyId: null, links: [] },
    channel: "plain",
    notice: "first",
  },
  {
    name: "it, burning",
    clip: { made: "first", burnAfterRead: true, keyId: null, links: [] },
    channel: "plain burning",
    notice: "first",
  },
  {
    name: "it, under a key",
    clip: { made: "first", burnAfterRead: false, keyId: "keyidkeyidkeyid0", links: [] },
    channel: "key",
    notice: "first",
  },
  {
    name: "it, under another key",
    clip: { made: "first", burnAfterRead: false, keyId: "keyidkeyidkeyid1", links: [] },
    channel: "other key",
    notice: "first",
  },
  {
    name: "it, under a key, burning",
    clip: { made: "first", burnAfterRead: true, keyId: "keyidkeyidkeyid0", links: [] },
    channel: "key burning",
    notice: "first",
  },
  {
    name: "a clip made again under the name",
    clip: { made: "again", burnAfterRead: false, keyId: null, links: [] },
    channel: "again",
    notice: "again",
  },
  {
    name: "the plain clip, with a write link",
    clip: { made: "first", burnAfterRead: false, keyId: null, links: [WRITE_LINK] },
    channel: "plain",
    notice: "first",
  },
  {
    name: "it, with a read link",
    clip: { made: "first", burnAfterRead: false, keyId: null, links: [READ_A] },
    channel: "read a",
    notice: "first",
  },
  {
    name: "it, with another read link in its place",
    clip: { made: "first", burnAfterRead: false, keyId: null, links: [READ_B] },
    channel: "read b",
    notice: "first",
  },
  {
    name: "it, with both read links",
    clip: { made: "first", burnAfterRead: false, keyId: null, links: [READ_A, READ_B] },
    channel: "read a b",
    notice: "first",
  },
  {
    name: "it, with both read links given the other way",
    clip: { made: "first", burnAfterRead: false, keyId: null, links: [READ_B, READ_A] },
    channel: "read a b",
    notice: "first",
  },
  {
    name: "it, with a read link and a write link",
    clip: { made: "first", burnAfterRead: false, keyId: null, links: [READ_A, WRITE_LINK] },
    channel: "read a",
    notice: "first",
  },
];

/**
 * Each pair of `CHANNEL_SUBJECT_CASES` that `channelOf` or `noticeOf` splits otherwise than their
 * labels do (shared for two subjects of one label, apart for two of different labels), named;
 * empty when they split them as the table does.
 */
export function channelSplitMismatches(
  channelOf: (clip: SubjectClip | null) => string,
  noticeOf: (clip: SubjectClip | null) => string,
): string[] {
  const mismatches: string[] = [];
  for (const [i, a] of CHANNEL_SUBJECT_CASES.entries()) {
    for (const b of CHANNEL_SUBJECT_CASES.slice(i + 1)) {
      if ((channelOf(a.clip) === channelOf(b.clip)) !== (a.channel === b.channel)) {
        mismatches.push(`channel: ${a.name} / ${b.name}`);
      }
      if ((noticeOf(a.clip) === noticeOf(b.clip)) !== (a.notice === b.notice)) {
        mismatches.push(`notice: ${a.name} / ${b.name}`);
      }
    }
  }
  return mismatches;
}
