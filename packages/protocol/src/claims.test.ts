import { NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import {
  CLIP_EVENTS_TOPIC_CLAIM,
  CLIP_TOPIC_CLAIM,
  CLIP_WATCH_TOPIC_CLAIM,
  mayReceive,
  maySend,
  type TokenTopics,
} from "./claims.ts";
import { TOPIC_CASES } from "./topic-cases.ts";

describe("the channels a token admits, as the policies on realtime.messages do", () => {
  it.each(TOPIC_CASES)("$name: $admitted", ({ claims, topic, act, admitted }) => {
    // A token without the events claim verifies as no topics: our server refuses it before this.
    const topics: TokenTopics | null =
      claims?.eventsTopic === undefined
        ? null
        : {
            topic: claims.topic ?? null,
            eventsTopic: claims.eventsTopic,
            watchTopic: claims.watchTopic ?? null,
          };
    const rules = {
      receive: (t: TokenTopics) => mayReceive(t, topic, "broadcast"),
      hearPresence: (t: TokenTopics) => mayReceive(t, topic, "presence"),
      // A send is a broadcast or a presence alike.
      send: (t: TokenTopics) => maySend(t, topic),
    };
    expect(topics !== null && rules[act](topics)).toBe(admitted);
  });
});

it("spells the channel claims in snake_case, as JWT claims are", () => {
  expect(CLIP_TOPIC_CLAIM).toMatch(NAME_CASE.snake);
  expect(CLIP_EVENTS_TOPIC_CLAIM).toMatch(NAME_CASE.snake);
  expect(CLIP_WATCH_TOPIC_CLAIM).toMatch(NAME_CASE.snake);
});
