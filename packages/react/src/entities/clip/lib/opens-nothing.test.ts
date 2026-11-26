import { describe, expect, it } from "vitest";
import { type ClipLoadSeen, opensNothing } from "./opens-nothing";

const CREATED_AT = "2026-01-01T00:00:00.000Z";
const LOAD_AT = 10;

const none: ClipLoadSeen = { found: null, requestedAt: LOAD_AT };
const under = (salt: string | null): ClipLoadSeen => ({ found: { salt }, requestedAt: LOAD_AT });

describe("opensNothing", () => {
  it.each([
    ["a key kept for a clip, the name now empty", "salt", CREATED_AT, 5, none, true],
    ["a key kept before its clip was made, the name empty", "salt", null, 5, none, false],
    ["a key kept before its clip was made, a plain clip found", "salt", null, 5, under(null), true],
    ["the clip's own key", "salt", CREATED_AT, 5, under("salt"), false],
    [
      "a key under a passphrase the clip no longer has",
      "salt",
      CREATED_AT,
      5,
      under("salt2"),
      true,
    ],
    ["a key kept as the load was asked for", "salt", CREATED_AT, LOAD_AT, none, false],
    ["a key kept after the load was asked for", "salt", CREATED_AT, 11, under("other"), false],
  ] as const)("%s: %s", (_case, salt, createdAt, keptAt, load, expected) => {
    expect(opensNothing({ salt, createdAt, keptAt }, load)).toBe(expected);
  });
});
