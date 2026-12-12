import { NAME_CASE } from "@copypaste/vitest-config";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { PEER_EVENTS, SERVER_EVENTS } from "./clip-message.ts";
import {
  DIRECT_EVENTS,
  DirectBoxed,
  MAX_DIRECT_BOX_BYTES,
  MAX_DIRECT_CANDIDATES,
  MAX_DIRECT_INFO_BYTES,
  MAX_DIRECT_SDP_BYTES,
  parseDirectControl,
  parseDirectSignal,
} from "./direct-signal.ts";

const TO = { id: "t-1", from: "alice", to: "bob" };
const KEY = `B${"A".repeat(86)}`;
const DIGEST = "A".repeat(43);

describe("parseDirectSignal", () => {
  const valid: Record<string, Record<string, unknown>> = {
    "direct-invite": { ...TO, presenceKey: "p-alice", encrypted: false, info: "eyJ9" },
    "direct-accept": { ...TO, presenceKey: "p-bob", commitment: DIGEST },
    "direct-offer": { ...TO, sdp: "v=0", publicKey: KEY },
    "direct-answer": { ...TO, sdp: "v=0", publicKey: KEY, nonce: DIGEST },
    "direct-sealed": { ...TO, box: "AbC-_9" },
    "direct-end": { ...TO, reason: "declined" },
  };

  it.each(Object.entries(valid))("accepts %s", (event, payload) => {
    expect(parseDirectSignal(event, payload)).toEqual({ event, payload });
  });

  it("names every event it accepts, each kebab-case, none a clip message's", () => {
    expect([...DIRECT_EVENTS].sort()).toEqual(Object.keys(valid).sort());
    for (const event of DIRECT_EVENTS) expect(event).toMatch(NAME_CASE.kebab);
    const clipEvents: readonly string[] = [...PEER_EVENTS, ...SERVER_EVENTS];
    for (const event of DIRECT_EVENTS) expect(clipEvents).not.toContain(event);
  });

  const invalid: [string, string, Record<string, unknown>][] = [
    ["an unknown event", "direct-other", { ...TO }],
    ["no receiver", "direct-end", { id: "t-1", from: "a", reason: "declined" }],
    ["an empty sender", "direct-end", { ...TO, from: "", reason: "declined" }],
    ["a long id", "direct-end", { ...TO, id: "x".repeat(65), reason: "declined" }],
    ["an unknown reason", "direct-end", { ...TO, reason: "bored" }],
    ["an invite with no presence key", "direct-invite", { ...TO, encrypted: false, info: "eyJ9" }],
    [
      "an invite to a long presence key",
      "direct-invite",
      { ...TO, to: "x".repeat(65), presenceKey: "p", encrypted: false, info: "eyJ9" },
    ],
    ["an accept with no presence key", "direct-accept", { ...TO, commitment: DIGEST }],
    [
      "an accept with an empty presence key",
      "direct-accept",
      { ...TO, presenceKey: "", commitment: DIGEST },
    ],
    ["a long address", "direct-end", { ...TO, to: "x".repeat(65), reason: "declined" }],
    [
      "info past its size",
      "direct-invite",
      { ...TO, presenceKey: "p", encrypted: false, info: "A".repeat(MAX_DIRECT_INFO_BYTES + 4) },
    ],
    ["info not base64", "direct-invite", { ...TO, presenceKey: "p", encrypted: false, info: "{}" }],
    [
      "a commitment too long",
      "direct-accept",
      { ...TO, presenceKey: "p", commitment: "A".repeat(44) },
    ],
    [
      "a commitment not base64url",
      "direct-accept",
      { ...TO, presenceKey: "p", commitment: "A+/=" },
    ],
    [
      "a commitment starting outside base64url",
      "direct-accept",
      { ...TO, presenceKey: "p", commitment: "+AA" },
    ],
    ["an empty sdp", "direct-offer", { ...TO, sdp: "", publicKey: KEY }],
    [
      "an sdp past its size",
      "direct-offer",
      { ...TO, sdp: "x".repeat(MAX_DIRECT_SDP_BYTES + 1), publicKey: KEY },
    ],
    ["a key too long", "direct-offer", { ...TO, sdp: "v=0", publicKey: `${KEY}A` }],
    ["no nonce", "direct-answer", { ...TO, sdp: "v=0", publicKey: KEY }],
    ["a box past its size", "direct-sealed", { ...TO, box: "A".repeat(MAX_DIRECT_BOX_BYTES + 1) }],
  ];
  it.each(invalid)("refuses %s", (_, event, payload) => {
    expect(parseDirectSignal(event, payload)).toBeNull();
  });
});

describe("DirectBoxed", () => {
  const candidate = { candidate: "candidate:1 1 udp 1 192.0.2.1 9 typ host", sdpMid: "0" };

  it("holds an end's reason, and a presence key", () => {
    const end = { kind: "end", seq: 2, reason: "mismatch" };
    const here = { kind: "here", seq: 3, presenceKey: "bob-2" };
    expect(v.parse(DirectBoxed, end)).toEqual(end);
    expect(v.parse(DirectBoxed, here)).toEqual(here);
    expect(v.is(DirectBoxed, { ...end, reason: "bored" })).toBe(false);
    expect(v.is(DirectBoxed, { ...here, presenceKey: "" })).toBe(false);
  });

  it("holds a confirmation's candidates, and a restart's description", () => {
    const confirmed = { kind: "confirmed", seq: 0, candidates: [candidate] };
    expect(v.parse(DirectBoxed, confirmed)).toEqual(confirmed);
    for (const type of ["offer", "answer"]) {
      const restart = { kind: "restart", seq: 1, type, sdp: "v=0", candidates: [] };
      expect(v.parse(DirectBoxed, restart)).toEqual(restart);
    }
  });

  it("refuses more candidates than a device has, a box with no place in order, and a restart of another type", () => {
    const many = Array.from({ length: MAX_DIRECT_CANDIDATES + 1 }, () => candidate);
    expect(v.is(DirectBoxed, { kind: "confirmed", seq: 0, candidates: many })).toBe(false);
    expect(v.is(DirectBoxed, { kind: "confirmed", seq: -1, candidates: [] })).toBe(false);
    expect(v.is(DirectBoxed, { kind: "confirmed", candidates: [] })).toBe(false);
    expect(
      v.is(DirectBoxed, { kind: "restart", seq: 1, type: "pranswer", sdp: "v=0", candidates: [] }),
    ).toBe(false);
  });
});

describe("parseDirectControl", () => {
  it.each([
    [{ t: "file", info: { name: "a.mp4", size: 5, type: "video/mp4" } }],
    [{ t: "ack", size: 65536 }],
    [{ t: "done", size: 5 }],
    [{ t: "cancel" }],
  ])("reads %j", (message) => {
    expect(parseDirectControl(JSON.stringify(message))).toEqual(message);
  });

  it.each([
    ["not JSON", "{"],
    ["an unknown message", JSON.stringify({ t: "hello" })],
    ["a negative ack", JSON.stringify({ t: "ack", size: -1 })],
    ["a presence key, which a sealed box carries", JSON.stringify({ t: "here", presenceKey: "b" })],
    ["a fractional size", JSON.stringify({ t: "done", size: 1.5 })],
    ["a file with no name", JSON.stringify({ t: "file", info: { name: "", size: 1, type: "" } })],
  ])("refuses %s", (_, text) => {
    expect(parseDirectControl(text)).toBeNull();
  });
});
