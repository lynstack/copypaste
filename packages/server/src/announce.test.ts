import { beforeEach, describe, expect, it, vi } from "vitest";
import { announce } from "./announce.ts";
import { clipTopics } from "./live-sync/channel-topics.ts";
import type { LiveSync } from "./live-sync/live-sync.ts";
import { testDeps } from "./test/test-deps.ts";

const SECRET = "s".repeat(32);
const pending: (() => Promise<void>)[] = [];
const broadcast = vi.fn(async (..._message: unknown[]) => {});
const liveSync: LiveSync = {
  signingKey: () => {
    throw new Error("An announcement signs nothing");
  },
  topicSecret: () => SECRET,
  driver: () => ({ broadcast }),
};
const deps = testDeps({
  liveSync: () => liveSync,
  log: vi.fn(),
  after: (task) => void pending.push(task),
});

async function announceAndSettle() {
  announce(deps, "my-clip", null, { event: "deleted", payload: {} });
  await Promise.all(pending.map((task) => task()));
}

beforeEach(() => {
  pending.length = 0;
  deps.liveSync = () => liveSync;
  vi.mocked(deps.log).mockClear();
  broadcast.mockClear();
});

describe("announce", () => {
  it("broadcasts the change on the clip's events channel, after the response", async () => {
    announce(deps, "my-clip", null, { event: "deleted", payload: {} });
    expect(broadcast).not.toHaveBeenCalled();
    await Promise.all(pending.map((task) => task()));
    const { eventsTopic } = clipTopics({ slug: "my-clip", clip: null }, SECRET);
    expect(broadcast).toHaveBeenCalledExactlyOnceWith(eventsTopic, "deleted", {});
    expect(deps.log).not.toHaveBeenCalled();
  });

  it.each([
    ["burn-after-read", { burn_after_read: false }],
    ["its key", { key_id: "BBBBBBBBBBBBBBBBBBBBBB==" }],
    ["its read links", { clip_links: [] }],
  ])("broadcasts on the events channel of the clip as it was, %s included", async (_, other) => {
    const clip = {
      id: "6f1c1a52-0a43-4c55-9a7e-2f0b1c2d3e4f",
      burn_after_read: true,
      encrypted: true,
      key_id: "AAAAAAAAAAAAAAAAAAAAAA==",
      clip_links: [{ link_id: "0d2e3f40-5a6b-4c7d-8e9f-a0b1c2d3e4f5", kind: "read" as const }],
    };
    // A whole row, as the routes pass: only its id, burn-after-read, key and links count.
    const row = { ...clip, version: 3 };
    announce(deps, "my-clip", row, { event: "deleted", payload: {} });
    await Promise.all(pending.map((task) => task()));
    const { eventsTopic, noticeTopic } = clipTopics({ slug: "my-clip", clip }, SECRET);
    const changed = clipTopics({ slug: "my-clip", clip: { ...clip, ...other } }, SECRET);
    expect(broadcast.mock.calls).toEqual([
      [eventsTopic, "deleted", {}],
      [noticeTopic, "deleted", {}],
    ]);
    expect(eventsTopic).not.toBe(changed.eventsTopic);
  });

  it("tells an encrypted clip's notice channel of the change too, without its text", async () => {
    const clip = {
      id: "6f1c1a52-0a43-4c55-9a7e-2f0b1c2d3e4f",
      burn_after_read: false,
      clip_links: [],
    };
    const encrypted = { ...clip, encrypted: true, key_id: "AAAAAAAAAAAAAAAAAAAAAA==" };
    const payload = { createdAt: "2026-01-01T00:00:00.000Z", version: 3, encrypted: true };
    announce(deps, "my-clip", encrypted, {
      event: "saved",
      payload: { ...payload, update: "AQ==" },
    });
    await Promise.all(pending.map((task) => task()));
    const { eventsTopic, noticeTopic } = clipTopics({ slug: "my-clip", clip: encrypted }, SECRET);
    expect(broadcast.mock.calls).toEqual([
      [eventsTopic, "saved", { ...payload, update: "AQ==" }],
      [noticeTopic, "saved", payload],
    ]);
  });

  it("sends and logs nothing when live sync isn't set up", async () => {
    deps.liveSync = () => null;
    await announceAndSettle();
    expect(pending).toEqual([]);
    expect(broadcast).not.toHaveBeenCalled();
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("logs a failed broadcast, and the request still succeeds", async () => {
    const refusal = new Error("Realtime broadcast failed (500)");
    broadcast.mockRejectedValueOnce(refusal);
    await announceAndSettle();
    expect(deps.log).toHaveBeenCalledExactlyOnceWith("announce_error", { error: refusal });
  });
});
