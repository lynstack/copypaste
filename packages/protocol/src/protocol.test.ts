import { describe, expect, it } from "vitest";
import {
  applyPresenceDiff,
  ClientFrame,
  parseFrame,
  type PresenceState,
  realtimeHttpOrigin,
  ServerBroadcast,
  ServerFrame,
} from "./protocol.ts";

const frame = (message: unknown) => JSON.stringify(message);

describe("parseFrame", () => {
  it.each([
    { type: "auth", token: "t" },
    { type: "join", topic: "clip-a" },
    { type: "join", topic: "clip-a", presenceKey: "device-1" },
    { type: "leave", topic: "clip-a" },
    { type: "track", topic: "clip-a", ref: 1, payload: { device: "Phone" } },
    { type: "broadcast", topic: "clip-a", event: "typing", payload: {} },
    { type: "heartbeat", ref: 7 },
  ])("reads each message a browser sends: $type", (message) => {
    expect(parseFrame(ClientFrame, frame(message))).toEqual(message);
  });

  it.each([
    { type: "joined", topic: "clip-a" },
    { type: "ended", topic: "clip-a" },
    { type: "tracked", ref: 1, ok: false },
    { type: "broadcast", topic: "clip-a", event: "saved", payload: { version: 2 } },
    { type: "presence", topic: "clip-a", state: { "device-1": [{ presence_ref: "r" }] } },
    {
      type: "presence-diff",
      topic: "clip-a",
      joins: { "device-1": [{ presence_ref: "r2" }] },
      leaves: { "device-1": [{ presence_ref: "r" }] },
    },
    { type: "heartbeat", ref: 7 },
  ])("reads each message the server sends: $type", (message) => {
    expect(parseFrame(ServerFrame, frame(message))).toEqual(message);
  });

  it.each([
    ["text that isn't JSON", "{"],
    ["an unknown type", frame({ type: "shout", topic: "clip-a" })],
    ["an empty topic", frame({ type: "join", topic: "" })],
    ["a topic past 200 characters", frame({ type: "join", topic: "t".repeat(201) })],
    ["a ref that isn't a whole number", frame({ type: "heartbeat", ref: 1.5 })],
    ["a payload that isn't an object", frame({ type: "track", topic: "a", ref: 1, payload: 3 })],
  ])("refuses %s", (_, raw) => {
    expect(parseFrame(ClientFrame, raw)).toBeNull();
  });

  it("reads what the app's server posts to broadcast", () => {
    const posted = { topic: "clip-events-a", event: "saved", payload: { version: 3 } };
    expect(parseFrame(ServerBroadcast, frame(posted))).toEqual(posted);
    expect(parseFrame(ServerBroadcast, frame({ topic: "clip-events-a" }))).toBeNull();
  });
});

describe("applyPresenceDiff", () => {
  const one = { device: "one", presence_ref: "r1" };
  const oneAgain = { device: "one again", presence_ref: "r3" };
  const two = { device: "two", presence_ref: "r2" };
  const NONE: PresenceState = {};

  it.each([
    [
      "a join under a new key",
      { a: [one] },
      { joins: { b: [two] }, leaves: NONE },
      { a: [one], b: [two] },
    ],
    [
      "a join beside another under its key",
      { a: [one] },
      { joins: { a: [two] }, leaves: NONE },
      { a: [one, two] },
    ],
    [
      "a track again, its old ref leaving",
      { a: [one, two] },
      { joins: { a: [oneAgain] }, leaves: { a: [one] } },
      { a: [two, oneAgain] },
    ],
    [
      "the last one under a key leaving, the key going",
      { a: [one], b: [two] },
      { joins: NONE, leaves: { a: [one] } },
      { b: [two] },
    ],
    [
      "a leave of a ref it never had",
      { a: [one] },
      { joins: NONE, leaves: { a: [two] } },
      { a: [one] },
    ],
    [
      "a join of a ref it holds already",
      { a: [one] },
      { joins: { a: [one] }, leaves: NONE },
      { a: [one] },
    ],
    [
      "a leave under a key it doesn't hold",
      { a: [one] },
      { joins: NONE, leaves: { b: [two] } },
      { a: [one] },
    ],
    [
      "a leave of no presence_ref, matching none, nor a payload without one",
      { a: [one, "x", { device: "no ref" }] },
      { joins: NONE, leaves: { a: [{ device: "no ref" }, "x"] } },
      { a: [one, "x", { device: "no ref" }] },
    ],
  ] satisfies [string, PresenceState, Parameters<typeof applyPresenceDiff>[1], PresenceState][])(
    "applies %s",
    (_, state, diff, expected) => {
      const before = structuredClone(state);
      expect(applyPresenceDiff(state, diff)).toEqual(expected);
      expect(state).toEqual(before);
    },
  );
});

describe("realtimeHttpOrigin", () => {
  it.each([
    ["ws://localhost:27101", "http://localhost:27101"],
    ["wss://realtime.example.co", "https://realtime.example.co"],
  ])("takes %s's HTTP at %s", (wsOrigin, httpOrigin) => {
    expect(realtimeHttpOrigin(wsOrigin)).toBe(httpOrigin);
  });
});
