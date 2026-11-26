import { describe, expect, it } from "vitest";
import {
  compareClipVersions,
  createdBefore,
  isNextVersion,
  seenNoEarlier,
  type ClipOrder,
} from "./clip-order";

const CREATED = "2026-01-01T00:00:00.000Z";
const LATER = "2026-02-01T00:00:00.000Z";

describe("createdBefore", () => {
  it("orders clips by the instant they were created, however the server wrote it", () => {
    expect(createdBefore("2026-01-01T00:00:00Z", "2026-01-01T00:00:00.5Z")).toBe(true);
    expect(createdBefore("2026-01-01T00:00:00.5Z", "2026-01-01T00:00:00Z")).toBe(false);
    expect(createdBefore("2026-01-01T01:00:00+02:00", "2026-01-01T00:00:00Z")).toBe(true);
  });

  it("holds no clip before itself", () => {
    expect(createdBefore("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00Z")).toBe(false);
  });
});

describe("compareClipVersions", () => {
  it.each<{ case: string; a: [string, number]; b: [string, number]; order: ClipOrder }>([
    { case: "the same version of one clip", a: [CREATED, 2], b: [CREATED, 2], order: "same" },
    { case: "an earlier version of one clip", a: [CREATED, 1], b: [CREATED, 2], order: "older" },
    { case: "a later version of one clip", a: [CREATED, 3], b: [CREATED, 2], order: "newer" },
    {
      case: "a clip made before, at a later version",
      a: [CREATED, 9],
      b: [LATER, 0],
      order: "older",
    },
    {
      case: "a clip made after, at an earlier version",
      a: [LATER, 0],
      b: [CREATED, 9],
      order: "newer",
    },
    {
      case: "another clip made within the same millisecond",
      a: ["2026-01-01T00:00:00Z", 1],
      b: ["2026-01-01T00:00:00.000Z", 1],
      order: "unordered",
    },
  ])("$case: $order", ({ a, b, order }) => {
    const at = ([createdAt, version]: [string, number]) => ({ createdAt, version });
    expect(compareClipVersions(at(a), at(b))).toBe(order);
  });
});

describe("isNextVersion", () => {
  it.each([
    { case: "the version right after, same clip", prev: [CREATED, 2], next: true },
    { case: "the same version", prev: [CREATED, 3], next: false },
    { case: "two versions after", prev: [CREATED, 1], next: false },
    { case: "the next number of another clip", prev: [LATER, 2], next: false },
    { case: "a record of no clip", prev: [null, 2], next: false },
  ] as const)("$case: $next", ({ prev, next }) => {
    const [createdAt, version] = prev;
    expect(isNextVersion({ createdAt: CREATED, version: 3 }, { createdAt, version })).toBe(next);
  });
});

describe("seenNoEarlier", () => {
  it.each([
    { case: "nothing seen yet", seen: null, at: [CREATED, 0], noEarlier: true },
    {
      case: "the same clip, a later version",
      seen: [CREATED, 2],
      at: [CREATED, 3],
      noEarlier: true,
    },
    {
      case: "the same clip, the same version",
      seen: [CREATED, 2],
      at: [CREATED, 2],
      noEarlier: true,
    },
    {
      case: "the same clip, an earlier version",
      seen: [CREATED, 2],
      at: [CREATED, 1],
      noEarlier: false,
    },
    { case: "a clip made later", seen: [CREATED, 9], at: [LATER, 0], noEarlier: true },
    { case: "a clip made earlier", seen: [LATER, 0], at: [CREATED, 9], noEarlier: false },
  ] as const)("$case: $noEarlier", ({ seen, at, noEarlier }) => {
    const seenAs = seen && { createdAt: seen[0], version: seen[1] };
    expect(seenNoEarlier(seenAs, at[0], at[1])).toBe(noEarlier);
  });
});
