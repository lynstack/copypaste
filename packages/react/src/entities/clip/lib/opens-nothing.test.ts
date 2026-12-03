import { describe, expect, it } from "vitest";
import { type ClipLoadSeen, loadSeen, opensNothing } from "./opens-nothing";

const CREATED_AT = "2026-01-01T00:00:00.000Z";
const LOAD_AT = 10;

const none: ClipLoadSeen = { found: null, requestedAt: LOAD_AT };
const slotted = (...salts: string[]): ClipLoadSeen => ({ found: { salts }, requestedAt: LOAD_AT });

describe("opensNothing", () => {
  it.each([
    ["a key kept for a clip, the name now empty", CREATED_AT, 5, none, true],
    ["a key kept before its clip was made, the name empty", null, 5, none, false],
    ["a key kept before its clip was made, a plain clip found", null, 5, slotted(), true],
    ["a key of a slot the clip has", CREATED_AT, 5, slotted("other", "salt"), false],
    ["a key of a slot the clip no longer has", CREATED_AT, 5, slotted("salt2"), true],
    ["a key kept for a clip now plain", CREATED_AT, 5, slotted(), true],
    ["a key kept as the load was asked for", CREATED_AT, LOAD_AT, none, false],
    ["a key kept after the load was asked for", CREATED_AT, 11, slotted("other"), false],
  ] as const)("%s", (_case, createdAt, keptAt, load, expected) => {
    expect(opensNothing({ salt: "salt", createdAt, keptAt }, load)).toBe(expected);
  });
});

describe("loadSeen", () => {
  it.each([
    ["no clip", null, null],
    ["a plain clip", { encrypted: false }, { salts: [] }],
    ["an encrypted clip answered without its slots", { encrypted: true }, { salts: [] }],
    [
      "a clip's slots",
      { encrypted: true, keySlots: [{ salt: "a" }, { salt: "b" }] },
      { salts: ["a", "b"] },
    ],
  ] as const)("names %s", (_case, clip, found) => {
    expect(loadSeen(clip, LOAD_AT)).toEqual({ found, requestedAt: LOAD_AT });
  });
});
