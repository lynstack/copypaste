import { NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import {
  CLIP_EVENTS_TOPIC_CLAIM,
  CLIP_TOPIC_CLAIM,
  mayReceive,
  maySend,
  type TokenTopics,
} from "./claims.ts";
import { TOPIC_CASES } from "./topic-cases.ts";

describe("the channels a token admits, as the policies on realtime.messages do", () => {
  it.each(TOPIC_CASES)("$name: $admitted", ({ claims, topic, act, admitted }) => {
    // A token without a claim verifies as no topics: our server refuses it before this rule.
    const topics: TokenTopics | null =
      claims?.topic === undefined
        ? null
        : { topic: claims.topic, eventsTopic: claims.eventsTopic ?? "" };
    const rule = act === "send" ? maySend : mayReceive;
    expect(topics !== null && rule(topics, topic)).toBe(admitted);
  });
});

it("spells the channel claims in snake_case, as JWT claims are", () => {
  expect(CLIP_TOPIC_CLAIM).toMatch(NAME_CASE.snake);
  expect(CLIP_EVENTS_TOPIC_CLAIM).toMatch(NAME_CASE.snake);
});
