// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useRejoinOnMove } from "./use-rejoin-on-move";

const CREATED = "2026-01-01T00:00:00.000Z";
const OTHER_CLIP = "2026-01-02T00:00:00.000Z";
const KEY = "keyidkeyidkeyid0";

/** A join's grant of the clip made at `CREATED`, naming `channel`, with `overrides`. */
const joinedOn = (channel: string | null, overrides: { createdAt?: string } = {}) => ({
  createdAt: CREATED,
  burnAfterRead: channel === null ? null : false,
  keyId: null as string | null,
  channel,
  ...overrides,
});

/** The clip made at `CREATED` as loaded, naming `channel`, with `overrides`. */
const loadedOn = (
  channel: string | null,
  overrides: { burnAfterRead?: boolean; keyId?: string | null } = {},
) => ({ createdAt: CREATED, burnAfterRead: false, keyId: null, channel, ...overrides });

type Joined = ReturnType<typeof joinedOn> | null;
type Loaded = ReturnType<typeof loadedOn> | null;

/** The hook rendered over `steps` of what is joined and loaded, and how many times it rejoined. */
function rejoinsOver(steps: [Joined, Loaded][]) {
  const rejoin = vi.fn();
  const [first, ...rest] = steps;
  if (!first) throw new Error("No step");
  const { rerender } = renderHook(
    ([joined, loaded]: [Joined, Loaded]) => useRejoinOnMove(joined, loaded, rejoin),
    { initialProps: first },
  );
  for (const step of rest) rerender(step);
  return rejoin.mock.calls.length;
}

describe("useRejoinOnMove", () => {
  it.each<[string, [Joined, Loaded][], number]>([
    ["the clip loaded on the channels joined", [[joinedOn("a"), loadedOn("a")]], 0],
    ["the clip loaded on channels it moved to", [[joinedOn("a"), loadedOn("b")]], 1],
    [
      "a rejoin that found the channels of a grant newer than the load, again",
      [
        [joinedOn("a"), loadedOn("b")],
        // Rejoining: no channel while it joins.
        [null, loadedOn("b")],
        [joinedOn("c"), loadedOn("b")],
        [null, loadedOn("b")],
        [joinedOn("c"), loadedOn("b")],
      ],
      1,
    ],
    [
      "a load catching up with that grant",
      [
        [joinedOn("a"), loadedOn("b")],
        [joinedOn("c"), loadedOn("b")],
        [joinedOn("c"), loadedOn("c")],
      ],
      1,
    ],
    [
      "the channels moving twice",
      [
        [joinedOn("a"), loadedOn("b")],
        [joinedOn("b"), loadedOn("b")],
        [joinedOn("b"), loadedOn("c")],
      ],
      2,
    ],
    [
      "the channels moving back to those it moved to before",
      [
        [joinedOn("a"), loadedOn("b")],
        [null, loadedOn("b")],
        [joinedOn("c"), loadedOn("b")],
        [joinedOn("c"), loadedOn("c")],
        [joinedOn("c"), loadedOn("b")],
      ],
      2,
    ],
    ["a join of the notices alone", [[joinedOn(null), loadedOn("b")]], 0],
    ["a clip known by its locked form", [[joinedOn("a"), loadedOn(null)]], 0],
    [
      "another clip than the one joined",
      [[joinedOn("a", { createdAt: OTHER_CLIP }), loadedOn("b")]],
      0,
    ],
    [
      "the clip turned burn-after-read",
      [[joinedOn("a"), loadedOn("b", { burnAfterRead: true })]],
      0,
    ],
    ["the clip under a key", [[joinedOn("a"), loadedOn("b", { keyId: KEY })]], 0],
    ["no join yet", [[null, loadedOn("b")]], 0],
    ["no clip loaded", [[joinedOn("a"), null]], 0],
  ])("rejoins for %s as many times as it should", (_, steps, rejoins) => {
    expect(rejoinsOver(steps)).toBe(rejoins);
  });
});
