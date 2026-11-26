import type { TokenTopics } from "./claims.ts";

/**
 * Which channels a live-sync token admits, as one table both ends run: the policies on
 * `realtime.messages` (packages/db/integration/supabase-roles.integration.ts, on the local
 * Supabase) and our realtime server's rule (`mayReceive`, `maySend`). A change to either fails
 * until the other agrees. `claims` null: a token with neither claim.
 */
export type TopicCase = {
  name: string;
  claims: Partial<TokenTopics> | null;
  topic: string;
  /** "receive": hears what is sent there; "send": a broadcast or presence there. */
  act: "receive" | "send";
  admitted: boolean;
};

const BOTH = { topic: "clip-a", eventsTopic: "clip-events-a" };

export const TOPIC_CASES: TopicCase[] = [
  { name: "its channel, to hear", claims: BOTH, topic: "clip-a", act: "receive", admitted: true },
  { name: "its channel, to send", claims: BOTH, topic: "clip-a", act: "send", admitted: true },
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
