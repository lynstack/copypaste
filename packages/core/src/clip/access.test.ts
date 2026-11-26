import { describe, expect, it } from "vitest";
import { canDo, type ClipAction } from "./access.ts";

const normal = { burnAfterRead: false };
const burn = { burnAfterRead: true };

// [action, stranger on a normal clip, stranger on a burn clip]
const MATRIX: [ClipAction, boolean, boolean][] = [
  ["edit", true, false],
  ["extend", true, false],
  ["delete", true, false],
  ["attachFiles", true, false],
  ["readText", true, false],
  ["readFiles", true, false],
  ["liveSync", true, false],
  ["changeBurn", false, false],
  ["changeEncryption", false, false],
  ["changeLifetime", false, false],
];

describe("clip access", () => {
  it.each(MATRIX)("%s: stranger normal=%s, stranger burn=%s, creator always", (action, n, b) => {
    expect(canDo(action, normal, false)).toBe(n);
    expect(canDo(action, burn, false)).toBe(b);
    expect(canDo(action, normal, true)).toBe(true);
    expect(canDo(action, burn, true)).toBe(true);
  });

  it("lets anyone wait on the live-sync channel of a name with no clip, and nothing else", () => {
    for (const [action] of MATRIX) expect(canDo(action, null, false)).toBe(action === "liveSync");
  });
});
