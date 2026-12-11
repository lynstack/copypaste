// @vitest-environment jsdom
import type { JoinStatus } from "@copypaste/client/realtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkRealtimeGrant } from "#/shared/api";
import { setClientConfig } from "#/shared/config";
import { watchAsReader, type WatchStatus } from "./watch-as-reader";

/** The connection the watch makes: each channel's handlers and join, by topic. */
const fake = {
  heard: {} as Record<string, Record<string, (payload: unknown) => unknown>>,
  joined: {} as Record<string, (status: JoinStatus) => void>,
  presence: [] as string[],
  sent: [] as string[],
  closed: 0,
  token: null as (() => Promise<string>) | null,
};

vi.mock("./realtime-clients", async () => ({
  connectHostRealtime: async () => async (token: () => Promise<string>) => {
    fake.token = token;
    await token();
    return {
      channel(topic: string, options?: unknown) {
        if (options) fake.presence.push(topic);
        return {
          onBroadcast(event: string, hear: (payload: unknown) => unknown) {
            (fake.heard[topic] ??= {})[event] = hear;
          },
          onPresenceSync: () => fake.presence.push(topic),
          join(onStatus: (status: JoinStatus) => void) {
            fake.joined[topic] = onStatus;
          },
          track: async () => {
            fake.presence.push(topic);
            return true;
          },
          send: (event: string) => void fake.sent.push(event),
        };
      },
      close: () => void fake.closed++,
    };
  },
}));

const GRANT: LinkRealtimeGrant = {
  watchTopic: "clip-abc",
  eventsTopic: "clip-events-abc",
  forClip: { createdAt: "2026-01-01T00:00:00.000Z", keyId: null, channel: "0123456789abcdef" },
  token: "token",
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  issuedAt: 5,
};

beforeEach(() => {
  setClientConfig({
    basePath: "",
    supabaseUrl: "https://example.supabase.co",
    supabasePublishableKey: "sb_publishable_key",
  });
});

afterEach(() => {
  fake.heard = {};
  fake.joined = {};
  fake.presence = [];
  fake.sent = [];
  fake.closed = 0;
  fake.token = null;
});

async function watch(grants = [GRANT]) {
  const statuses: WatchStatus[] = [];
  const messages: unknown[] = [];
  const eventsJoined = vi.fn();
  let given = 0;
  const watching = await watchAsReader({
    grant: async () => grants[Math.min(given++, grants.length - 1)] ?? GRANT,
    onMessage: (message) => messages.push(message),
    onEventsJoined: eventsJoined,
    onStatus: (status) => statuses.push(status),
  });
  return { watching, statuses, messages, eventsJoined, granted: () => given };
}

describe("watchAsReader", () => {
  it("hears what devices type where it watches and what the server announces, unseen", async () => {
    const { watching, messages, statuses } = await watch();
    expect(watching.forClip).toEqual(GRANT.forClip);
    expect(Object.keys(fake.heard["clip-abc"] ?? {})).toEqual([
      "update",
      "cursor",
      "cursors-wanted",
    ]);
    expect(Object.keys(fake.heard["clip-events-abc"] ?? {})).toEqual([
      "saved",
      "changed",
      "entries-changed",
      "deleted",
    ]);
    expect(fake.presence).toEqual([]);
    fake.heard["clip-abc"]?.update?.({ update: "u", root: 1, encrypted: false });
    fake.heard["clip-events-abc"]?.deleted?.({});
    expect(messages).toEqual([
      { event: "update", payload: { update: "u", root: 1, encrypted: false } },
      { event: "deleted", payload: {} },
    ]);
    expect(statuses).toEqual(["connecting"]);
    expect(fake.sent).toEqual([]);
  });

  it("is live once both channels joined, connecting until then, offline once either drops", async () => {
    const { statuses, eventsJoined } = await watch();
    fake.joined["clip-abc"]?.("joined");
    fake.joined["clip-events-abc"]?.("joined");
    fake.joined["clip-abc"]?.("ended");
    expect(statuses).toEqual(["connecting", "live", "offline"]);
    expect(eventsJoined).toHaveBeenCalledTimes(1);
  });

  it("is offline once a channel refuses its join, whatever the other answered", async () => {
    const { statuses } = await watch();
    fake.joined["clip-events-abc"]?.("ended");
    expect(statuses).toEqual(["connecting", "offline"]);
  });

  it("says its events joined only as that channel does, each time", async () => {
    const { eventsJoined } = await watch();
    fake.joined["clip-abc"]?.("joined");
    fake.joined["clip-events-abc"]?.("ended");
    expect(eventsJoined).not.toHaveBeenCalled();
    fake.joined["clip-events-abc"]?.("joined");
    fake.joined["clip-events-abc"]?.("joined");
    expect(eventsJoined).toHaveBeenCalledTimes(2);
  });

  it("tells nothing once closed", async () => {
    const { watching, statuses, eventsJoined } = await watch();
    watching.close();
    fake.joined["clip-events-abc"]?.("joined");
    fake.joined["clip-abc"]?.("ended");
    expect(statuses).toEqual(["connecting"]);
    expect(eventsJoined).not.toHaveBeenCalled();
  });

  it("tells the server's limit that ended it, over the drop before", async () => {
    const { statuses } = await watch();
    fake.joined["clip-abc"]?.("ended");
    fake.joined["clip-events-abc"]?.("ended");
    fake.joined["clip-events-abc"]?.("addressFull");
    expect(statuses).toEqual(["connecting", "offline", "offline", "addressFull"]);
  });

  it("asks for a new grant once the one it holds runs low, and stops when closed", async () => {
    const low = { ...GRANT, expiresAt: Math.floor(Date.now() / 1000) + 1 };
    const { watching, statuses, granted } = await watch([low, GRANT]);
    // The connection asked for its token at once: the first grant ran low, so a second came.
    expect(granted()).toBe(2);
    await fake.token?.();
    expect(granted()).toBe(2);
    watching.close();
    fake.joined["clip-abc"]?.("joined");
    expect(fake.closed).toBe(1);
    expect(statuses).toEqual(["connecting"]);
  });
});
