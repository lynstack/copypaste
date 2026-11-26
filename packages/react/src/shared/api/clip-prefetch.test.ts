import type { ClipGetResponse } from "@copypaste/protocol/api";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type * as ClipPrefetch from "./clip-prefetch";

const get = vi.fn<(slug: string) => Promise<ClipGetResponse>>();
// A promise of its own, as the spy handles each one it returns, to record how it settled.
vi.mock("./clip-api", () => ({ api: { get: (slug: string) => get(slug).then((res) => res) } }));

// The cache is module state: each test takes a fresh copy, holding nothing yet.
let prefetchClip: typeof ClipPrefetch.prefetchClip;
let primeClip: typeof ClipPrefetch.primeClip;
let takeClip: typeof ClipPrefetch.takeClip;

const sealed = (slug: string): ClipGetResponse => ({
  clip: {
    slug,
    sealed: true,
    encrypted: false,
    salt: null,
    keyKind: null,
    kdfIterations: null,
    keyCheck: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
  },
});

beforeEach(async () => {
  vi.resetModules();
  ({ prefetchClip, primeClip, takeClip } = await import("./clip-prefetch"));
  get.mockReset();
  get.mockImplementation(async (slug) => sealed(`fetched-${slug}`));
});

describe("clip cache", () => {
  it("serves a primed clip without fetching", async () => {
    primeClip("a", sealed("primed"), Date.now());
    expect(await takeClip("a").res).toEqual(sealed("primed"));
    expect(get).not.toHaveBeenCalled();
  });

  it("hands out an entry only once", async () => {
    primeClip("b", sealed("primed"), Date.now());
    await takeClip("b").res;
    expect(await takeClip("b").res).toEqual(sealed("fetched-b"));
  });

  it("reuses an in-flight prefetch instead of fetching twice", async () => {
    prefetchClip("c");
    expect(await takeClip("c").res).toEqual(sealed("fetched-c"));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("says when the response it hands out was asked for", async () => {
    vi.useFakeTimers({ now: 1_000 });
    prefetchClip("f");
    vi.setSystemTime(5_000);
    expect(takeClip("f").requestedAt).toBe(1_000);
    expect(takeClip("f").requestedAt).toBe(5_000);
  });

  it("says a primed response was asked for when the request that brought it was sent", () => {
    vi.useFakeTimers({ now: 5_000 });
    primeClip("g", sealed("primed"), 1_000);
    expect(takeClip("g").requestedAt).toBe(1_000);
  });

  it("serves a primed clip whose create took longer than an entry stays fresh", async () => {
    vi.useFakeTimers({ now: 60_000 });
    primeClip("h", sealed("primed"), 0);
    expect(await takeClip("h").res).toEqual(sealed("primed"));
    expect(get).not.toHaveBeenCalled();
  });

  it("ignores stale entries", async () => {
    vi.useFakeTimers({ now: 0 });
    primeClip("d", sealed("old"), Date.now());
    vi.setSystemTime(60_000);
    expect(await takeClip("d").res).toEqual(sealed("fetched-d"));
  });

  it("does not leak an unhandled rejection when a prefetch fails and is never used", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    onTestFinished(() => void process.off("unhandledRejection", unhandled));
    get.mockRejectedValueOnce(new Error("offline"));
    prefetchClip("e");
    // Node reports a rejection no handler took once the turn's microtasks have run.
    await new Promise((r) => setTimeout(r, 0));
    expect(unhandled).not.toHaveBeenCalled();
  });
});
