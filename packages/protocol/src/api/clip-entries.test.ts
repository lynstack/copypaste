import {
  ENTRY_KEY_MAC_LENGTH,
  MAX_ENTRY_BYTES,
  MAX_PENDING_ENTRIES,
  MAX_STORED_ENTRY_BYTES,
} from "@copypaste/core/limits";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  ClipEntriesResponse,
  ClipInboxResponse,
  DropEntriesResponse,
  SendEntryRequest,
  SendEntryResponse,
  TakenEntries,
} from "./clip-entries.ts";
import { SaveClipRequest } from "./clip-requests.ts";
import { SAVE_CASE } from "../../cases/index.ts";

const problem = (schema: v.GenericSchema, value: unknown) =>
  v.safeParse(schema, value, { abortEarly: true }).issues?.[0]?.message ?? null;

const { keyId } = SAVE_CASE;
const ENTRY = `entry must be text of 1 to ${MAX_ENTRY_BYTES} bytes, or one sealed`;
const SEALED = "QUJD";

describe("SendEntryRequest", () => {
  it.each([
    ["an entry as written, under no key", { keyId: null, entry: "xin chào ✓" }],
    ["one as written at its largest", { keyId: null, entry: "a".repeat(MAX_ENTRY_BYTES) }],
    ["one sealed to a key", { keyId, entry: SEALED }],
    ["one sealed at its largest", { keyId, entry: "A".repeat(MAX_STORED_ENTRY_BYTES) }],
  ])("takes %s", (_, body) => {
    expect(v.parse(SendEntryRequest, body)).toStrictEqual(body);
  });

  // [case, body, the first problem it names]
  it.each([
    ["no body of its shape", null, "Send keyId and entry."],
    ["no key named", { entry: "x" }, "Send keyId and entry."],
    [
      "a key id that isn't one",
      { keyId: "k", entry: SEALED },
      "keyId must be a valid key id or null",
    ],
    ["an entry that isn't text", { keyId: null, entry: 1 }, ENTRY],
    ["an empty entry", { keyId: null, entry: "" }, ENTRY],
    [
      "one as written past its largest",
      { keyId: null, entry: "a".repeat(MAX_ENTRY_BYTES + 1) },
      ENTRY,
    ],
    // Counted as UTF-8: each of these is three bytes.
    [
      "one past its largest in bytes",
      { keyId: null, entry: "✓".repeat(MAX_ENTRY_BYTES / 3 + 1) },
      ENTRY,
    ],
    ["one as written that can't be stored", { keyId: null, entry: "a\u0000b" }, ENTRY],
    ["one under a key that isn't base64", { keyId, entry: "not sealed!" }, ENTRY],
    [
      "one sealed past its largest",
      { keyId, entry: "A".repeat(MAX_STORED_ENTRY_BYTES + 4) },
      ENTRY,
    ],
  ])("refuses %s", (_, body, message) => {
    expect(problem(SendEntryRequest, body)).toBe(message);
  });
});

describe("TakenEntries", () => {
  const COUNT = `count must be a whole number from 1 to ${MAX_PENDING_ENTRIES}`;

  it("names the entries up to one, by how many they are", () => {
    const taken = { through: 7, count: MAX_PENDING_ENTRIES };
    expect(v.parse(TakenEntries, taken)).toStrictEqual(taken);
  });

  it.each([
    ["none named", null, "entries must name the entries taken: through and count"],
    ["no entry they go up to", { through: 0, count: 1 }, "through must be an entry's seq"],
    ["a count of none", { through: 1, count: 0 }, COUNT],
    ["more than a clip holds", { through: 1, count: MAX_PENDING_ENTRIES + 1 }, COUNT],
    ["half an entry", { through: 1, count: 1.5 }, COUNT],
  ])("refuses %s", (_, taken, message) => {
    expect(problem(TakenEntries, taken)).toBe(message);
  });
});

describe("SaveClipRequest's entries", () => {
  const append = {
    update: "dXBk",
    mustExist: true,
    baseVersion: 3,
    baseCreatedAt: SAVE_CASE.createdAt,
    expectKeyId: null,
  };
  const entries = { through: 4, count: 2 };

  it("are named by the update that merges them", () => {
    expect(v.parse(SaveClipRequest, { ...append, entries })).toMatchObject({ entries });
  });

  it("are refused with anything but an update", () => {
    const whole = { content: "c", mustExist: true, baseCreatedAt: SAVE_CASE.createdAt, entries };
    expect(problem(SaveClipRequest, whole)).toBe("entries is sent only with update");
  });
});

describe("the entries responses", () => {
  const inbox = {
    keyId,
    entryPublicKey: SAVE_CASE.entryKey.publicKey,
    entryKeyMac: SAVE_CASE.entryKeyMac,
  };

  it("tell a write-only link's holder how to seal, and nothing else", () => {
    expect(v.parse(ClipInboxResponse, { inbox, slug: "name" })).toStrictEqual({ inbox });
    const plain = { keyId: null, entryPublicKey: null, entryKeyMac: null };
    expect(v.is(ClipInboxResponse, { inbox: plain })).toBe(true);
    expect(v.is(ClipInboxResponse, { inbox: { ...inbox, entryKeyMac: "short" } })).toBe(false);
    expect(SAVE_CASE.entryKeyMac).toHaveLength(ENTRY_KEY_MAC_LENGTH);
  });

  it("say an entry was sent, and nothing of the clip", () => {
    expect(v.parse(SendEntryResponse, { sent: true, version: 4 })).toStrictEqual({ sent: true });
    expect(v.is(SendEntryResponse, { sent: false })).toBe(false);
  });

  it("list a clip's entries with what opens them and the links it holds", () => {
    const listed = {
      entryKey: { keyId, ...SAVE_CASE.entryKey },
      entries: [
        { seq: 3, keyId, entry: SEALED },
        { seq: 4, keyId: null, entry: "as written" },
      ],
      links: [
        {
          linkId: "11111111-1111-4111-8111-111111111111",
          kind: "write",
          secret: "AbC_-9xyzXYZ0123456789",
          keyId: null,
        },
      ],
    };
    expect(v.parse(ClipEntriesResponse, listed)).toStrictEqual(listed);
    expect(v.is(ClipEntriesResponse, { entryKey: null, entries: [], links: [] })).toBe(true);
    // The clip's links come with its entries: a list without them is no answer.
    expect(v.is(ClipEntriesResponse, { entryKey: null, entries: [] })).toBe(false);
    const tooMany = Array.from({ length: MAX_PENDING_ENTRIES + 1 }, (_, i) => ({
      seq: i + 1,
      keyId: null,
      entry: "x",
    }));
    expect(v.is(ClipEntriesResponse, { entryKey: null, entries: tooMany, links: [] })).toBe(false);
  });

  it("say how many entries a clip still holds after a drop", () => {
    expect(v.parse(DropEntriesResponse, { pendingEntries: 0 })).toStrictEqual({
      pendingEntries: 0,
    });
    expect(v.is(DropEntriesResponse, { pendingEntries: -1 })).toBe(false);
  });
});
