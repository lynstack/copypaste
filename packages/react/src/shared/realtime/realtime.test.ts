// @vitest-environment jsdom
import { LiveSyncSetupError } from "@copypaste/client/live-sync-settings";
import type { JoinStatus } from "@copypaste/client/realtime";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type RealtimeGrant, type DeviceKey } from "#/shared/api";
import { setClientConfig } from "#/shared/config";
import { generateDeviceKey } from "./device-key";
import {
  connectClipChannel,
  hostRunsLiveSync,
  MAX_DIRECT_SIGNALS_PER_SECOND,
  preloadRealtime,
  TOKEN_REFRESH_MARGIN_SECONDS,
  TRACK_RETRY_MS,
} from "./realtime";
import {
  createRealtimeClients,
  NoLiveSyncError,
  preloadRealtimeClient,
  type InstalledRealtimeClients,
} from "./realtime-clients";
import { badge as signBadge, serverJwk } from "./test/owner-badge";
import { watchAsReader } from "./watch-as-reader";

/** A host on Supabase's Realtime. */
const SUPABASE = {
  basePath: "",
  realtimeDriver: "supabase",
  supabaseUrl: "https://example.supabase.co",
  supabasePublishableKey: "sb_publishable_key",
};

/** The fake transport's one connection, and what the code under test did on its channels. */
const fake = {
  tracked: [] as Record<string, unknown>[],
  /** What the next `track` calls resolve with; accepted once this runs out. */
  trackResults: [] as boolean[],
  /** While set, `track` resolves only once this settles, as with a server slow to respond. */
  trackHeld: null as Promise<boolean> | null,
  sent: [] as string[],
  /** The clip's channel's join callback: the channel with a presence key. */
  join: null as ((status: JoinStatus) => void) | null,
  /** Each channel's join callback, by topic. */
  joined: {} as Record<string, (status: JoinStatus) => void>,
  /** The presence-sync handler the code registered; resolves once the sync is handled. */
  sync: null as (() => Promise<void>) | null,
  presence: {} as Record<string, unknown[]>,
  /** How many times the connection was closed. */
  closed: 0,
  /** The broadcast handlers each channel registered, by topic and event. */
  heard: {} as Record<string, Record<string, (payload: unknown) => unknown>>,
  /** How many times loading the transport was started. */
  preloads: 0,
  /** How many times the `copypaste` transport, which these tests never connect, was preloaded. */
  copypastePreloads: 0,
  /** The token callback the connection was made with, which it asks on each authentication. */
  token: null as (() => Promise<string>) | null,
  /** The options each channel was made with, by topic. */
  options: {} as Record<string, { presenceKey: string } | undefined>,
  /** Each transport loaded, by its server's name. */
  loaded: [] as string[],
};

/** Supabase's transport, as the host installs it: one fake connection. */
const SUPABASE_CLIENT = {
  preload: () => void fake.preloads++,
  configure: () => {
    return async (token: () => Promise<string>) => {
      fake.token = token;
      await token();
      return {
        channel(topic: string, options?: { presenceKey: string }) {
          fake.heard[topic] ??= {};
          fake.options[topic] = options;
          return {
            onBroadcast(event: string, hear: (payload: unknown) => unknown) {
              (fake.heard[topic] ??= {})[event] = hear;
            },
            onPresenceSync(hear: (state: Record<string, unknown[]>) => unknown) {
              fake.sync = async () => void (await hear(fake.presence));
            },
            join(onStatus: (status: JoinStatus) => void) {
              if (options) fake.join = onStatus;
              fake.joined[topic] = onStatus;
            },
            async track(payload: Record<string, unknown>) {
              fake.tracked.push(payload);
              return fake.trackHeld ?? fake.trackResults.shift() ?? true;
            },
            send(event: string) {
              fake.sent.push(event);
            },
          };
        },
        close() {
          fake.closed++;
        },
      };
    };
  },
};

/** Our realtime server's transport, which these tests never connect. */
const COPYPASTE_CLIENT = {
  preload: () => void fake.copypastePreloads++,
  configure: () => {
    throw new Error("The copypaste transport was configured");
  },
};

/** A host installing both transports, each loaded only once its server is chosen. */
const EVERY_CLIENT: InstalledRealtimeClients = {
  supabase: async () => {
    fake.loaded.push("supabase");
    return SUPABASE_CLIENT;
  },
  copypaste: async () => {
    fake.loaded.push("copypaste");
    return COPYPASTE_CLIENT;
  },
};

const grant = (ownerBadge: RealtimeGrant["ownerBadge"]): RealtimeGrant => ({
  topic: "clip-abc",
  eventsTopic: "clip-events-abc",
  forClip: {
    createdAt: "2026-01-01T00:00:00.000Z",
    burnAfterRead: false,
    keyId: null,
    channel: "0123456789abcdef",
  },
  token: "token",
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  ownerKey: { kty: "EC", crv: "P-256", x: "x", y: "y" },
  ownerBadge,
  issuedAt: 5,
});

const meta = (joinedAt: number) => [{ joinedAt, device: "x", presence_ref: `r${joinedAt}` }];

/**
 * Connects, the clip's channel joined unless `join` is false, and its events channel too unless
 * `eventsJoin` is false.
 */
async function connect(grants: RealtimeGrant[], { join = true, eventsJoin = true } = {}) {
  const requested: DeviceKey[] = [];
  const onDevices = vi.fn();
  const onStatus = vi.fn();
  const onMessage = vi.fn();
  const onEventsJoined = vi.fn();
  const onDirect = vi.fn();
  const channel = await connectClipChannel({
    grant: async (deviceKey) => {
      requested.push(deviceKey);
      return defined(grants[Math.min(requested.length, grants.length) - 1]);
    },
    presenceKey: "me",
    device: "Test browser",
    maxDevices: 2,
    onMessage,
    onEventsJoined,
    onDirect,
    onDevices,
    onStatus,
  });
  if (join) fake.join?.("joined");
  if (eventsJoin) fake.joined["clip-events-abc"]?.("joined");
  return { channel, requested, onDevices, onStatus, onMessage, onEventsJoined, onDirect };
}

beforeEach(() => {
  fake.tracked = [];
  fake.trackResults = [];
  fake.sent = [];
  fake.join = null;
  fake.joined = {};
  fake.sync = null;
  fake.presence = {};
  fake.closed = 0;
  fake.heard = {};
  // The host's settings, which the transport is configured with, and its transports.
  setClientConfig(SUPABASE);
  createRealtimeClients(EVERY_CLIENT)();
  fake.loaded = [];
  fake.copypastePreloads = 0;
  fake.preloads = 0;
  fake.trackHeld = null;
  fake.token = null;
  fake.options = {};
});

describe("connectClipChannel", () => {
  it("hears the server's messages only on the events channel, which devices can't send to", async () => {
    const { channel, onMessage } = await connect([grant(null)]);
    expect(channel.noticesAlone).toBe(false);
    const peer = fake.heard["clip-abc"] ?? {};
    const server = fake.heard["clip-events-abc"] ?? {};
    expect(Object.keys(peer)).toEqual(
      expect.arrayContaining(["cursor", "cursors-wanted", "update"]),
    );
    const fromServer = ["changed", "deleted", "entries-changed", "saved"];
    for (const event of fromServer) expect(peer).not.toHaveProperty(event);
    expect(Object.keys(server).sort()).toEqual(fromServer);
    server.deleted?.({});
    expect(onMessage).toHaveBeenCalledWith({ event: "deleted", payload: {} });
  });

  it("catches up each time the events channel joins, which may have missed an announcement", async () => {
    const { onEventsJoined } = await connect([grant(null)], { eventsJoin: false });
    expect(onEventsJoined).not.toHaveBeenCalled();
    fake.joined["clip-events-abc"]?.("joined");
    fake.joined["clip-events-abc"]?.("joined");
    expect(onEventsJoined).toHaveBeenCalledTimes(2);
  });

  it("goes live only once the events channel joined too", async () => {
    const { onStatus } = await connect([grant(null)], { eventsJoin: false });
    fake.presence = { me: meta(1) };
    await fake.sync?.();
    expect(onStatus).not.toHaveBeenCalledWith("live");
    fake.joined["clip-events-abc"]?.("joined");
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("live"));
  });

  it("stays off when the events channel closed before the clip's channel went live", async () => {
    const { onStatus } = await connect([grant(null)], { eventsJoin: false });
    fake.joined["clip-events-abc"]?.("ended");
    fake.presence = { me: meta(1) };
    await fake.sync?.();
    expect(onStatus).toHaveBeenLastCalledWith("offline");
    expect(onStatus).not.toHaveBeenCalledWith("live");
  });

  it("goes live again once the events channel rejoins on its own", async () => {
    const { onStatus } = await connect([grant(null)]);
    fake.presence = { me: meta(1) };
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("live"));
    fake.joined["clip-events-abc"]?.("ended");
    expect(onStatus).toHaveBeenLastCalledWith("offline");
    fake.joined["clip-events-abc"]?.("joined");
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("live"));
  });

  it("goes live again once the clip's channel rejoins on its own", async () => {
    const { onStatus } = await connect([grant(null)]);
    fake.presence = { me: meta(1) };
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("live"));
    fake.join?.("ended");
    expect(onStatus).toHaveBeenLastCalledWith("offline");
    fake.join?.("joined");
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("live"));
  });

  it("reports offline when the events channel alone ends, so it joins again", async () => {
    const { onStatus } = await connect([grant(null)]);
    fake.joined["clip-events-abc"]?.("ended");
    expect(onStatus).toHaveBeenLastCalledWith("offline");
  });

  it.each([
    ["the events channel", "clip-events-abc"],
    ["the clip's channel", "clip-abc"],
  ])("reports the server's limit that ended %s", async (_, topic) => {
    const { onStatus } = await connect([grant(null)]);
    fake.joined[topic]?.("addressSpent");
    expect(onStatus).toHaveBeenLastCalledWith("addressSpent");
  });

  it.each(["supabaseUrl", "supabasePublishableKey"] as const)(
    "rejects before asking for a grant when the host gives no %s",
    async (name) => {
      setClientConfig({ ...SUPABASE, [name]: undefined });
      const grants = vi.fn();
      await expect(
        connectClipChannel({
          grant: grants,
          presenceKey: "me",
          device: "Test browser",
          maxDevices: 2,
          onMessage: vi.fn(),
          onEventsJoined: vi.fn(),
          onDirect: vi.fn(),
          onDevices: vi.fn(),
          onStatus: vi.fn(),
        }),
      ).rejects.toThrow("Missing the Supabase URL or publishable key");
      expect(grants).not.toHaveBeenCalled();
    },
  );

  it("publishes this device's key, the one its grants are asked for", async () => {
    const { requested } = await connect([grant(null)]);
    expect(fake.tracked).toHaveLength(1);
    expect(fake.tracked[0]).toMatchObject({ device: "Test browser", ownerBadge: null });
    expect(defined(fake.tracked[0]).deviceKey).toEqual(requested[0]);
  });

  it("fetches and publishes an owner badge once, after this device created the clip", async () => {
    const badge = { exp: 1, sig: "sig" };
    const { channel, requested } = await connect([grant(null), grant(badge)]);
    await channel.ensureOwnerBadge();
    expect(fake.tracked.at(-1)).toMatchObject({ ownerBadge: badge });
    await channel.ensureOwnerBadge();
    expect(requested).toHaveLength(2);
    expect(fake.tracked).toHaveLength(2);
  });

  it("forgets the devices and reports offline when the channel drops", async () => {
    const { onDevices, onStatus } = await connect([grant(null)]);
    fake.join?.("ended");
    expect(onDevices).toHaveBeenLastCalledWith([]);
    expect(onStatus).toHaveBeenLastCalledWith("offline");
  });

  it("leaves with status full when it comes after the device limit", async () => {
    const { onStatus, onDevices } = await connect([grant(null)]);
    fake.presence = { a: meta(1), b: meta(2), me: meta(3) };
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("full"));
    expect(fake.closed).toBe(1);
    expect(onDevices).not.toHaveBeenCalled();
    fake.join?.("ended"); // the socket closing after it left isn't "offline"
    expect(onStatus).toHaveBeenLastCalledWith("full");
  });

  it("goes live only once its own presence shows it within the limit, and sends nothing before", async () => {
    const { channel, onStatus } = await connect([grant(null)]);
    const message = { event: "changed", payload: {} } as const;
    expect(onStatus).toHaveBeenLastCalledWith("connecting");
    expect(channel.send(message)).toBe(false);

    fake.presence = { a: meta(1) }; // its own presence isn't listed yet
    await fake.sync?.();
    expect(onStatus).toHaveBeenLastCalledWith("connecting");

    fake.presence = { a: meta(1), me: meta(5) };
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("live"));
    expect(channel.send(message)).toBe(true);
  });

  it("leaves when an earlier device comes back past the limit, even after going live", async () => {
    const { onStatus } = await connect([grant(null)]);
    fake.presence = { a: meta(1), me: meta(5) };
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("live"));
    fake.presence = { a: meta(1), b: meta(2), me: meta(5) };
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("full"));
  });

  it("orders joins by the server's clock, not the device's", async () => {
    await connect([grant(null)]);
    expect(defined(fake.tracked[0]).joinedAt).toBe(5);
  });

  it("publishes its presence again after the server refuses it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    fake.trackResults = [false];
    await connect([grant(null)]);
    await vi.advanceTimersByTimeAsync(TRACK_RETRY_MS - 1);
    expect(fake.tracked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.tracked).toHaveLength(2);
  });

  it("asks for no grant once it has left as full", async () => {
    const { channel, onStatus, requested } = await connect([grant(null), grant(null)]);
    fake.presence = { a: meta(1), b: meta(2), me: meta(5) };
    fake.sync?.();
    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith("full"));
    await channel.ensureOwnerBadge();
    expect(requested).toHaveLength(1);
  });
});

/** Goes live: both channels joined, and this device's presence listed within the limit. */
async function live(grants: RealtimeGrant[] = [grant(null)]) {
  const connected = await connect(grants);
  fake.presence = { me: meta(5) };
  await fake.sync?.();
  await vi.waitFor(() => expect(connected.onStatus).toHaveBeenLastCalledWith("live"));
  return connected;
}

/** A direct transfer's signal, as a device sends one. */
const END = {
  event: "direct-end",
  payload: { id: "t-1", from: "a", to: "me", reason: "declined" },
} as const;

describe("connectClipChannel, for a direct transfer", () => {
  it("passes on the signals heard on the clip's channel that it can read", async () => {
    const { onDirect } = await live();
    fake.heard["clip-abc"]?.["direct-end"]?.(END.payload);
    fake.heard["clip-abc"]?.["direct-end"]?.({ ...END.payload, reason: "anything" });
    expect(onDirect.mock.calls).toEqual([[END]]);
    expect(Object.keys(fake.heard["clip-events-abc"] ?? {})).not.toContain("direct-end");
  });

  it("sends signals once let in, MAX_DIRECT_SIGNALS_PER_SECOND in any second", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { channel } = await connect([grant(null)]);
    expect(channel.sendDirect(END)).toBe(false);
    fake.presence = { me: meta(5) };
    await fake.sync?.();
    await vi.waitFor(() => expect(channel.sendDirect(END)).toBe(true));
    for (let i = 1; i < MAX_DIRECT_SIGNALS_PER_SECOND; i++)
      expect(channel.sendDirect(END)).toBe(true);
    expect(channel.sendDirect(END)).toBe(false);
    expect(fake.sent.filter((e) => e === "direct-end")).toHaveLength(MAX_DIRECT_SIGNALS_PER_SECOND);
    vi.advanceTimersByTime(1_000);
    expect(channel.sendDirect(END)).toBe(true);
  });
});

const statusCount = (onStatus: ReturnType<typeof vi.fn>, status: string) =>
  onStatus.mock.calls.filter(([reported]) => reported === status).length;

describe("connectClipChannel granted the events channel alone", () => {
  /** A grant naming no channel of the clip's: a device proving no key of an encrypted clip. */
  const eventsAlone = (): RealtimeGrant => ({ ...grant(null), topic: null });

  it("joins the events channel alone, hearing the server, and sends nothing", async () => {
    const { channel, onMessage, onStatus, onEventsJoined, requested } = await connect([
      eventsAlone(),
    ]);
    // The clip's notices alone: the page joins again once it may sync.
    expect(channel.noticesAlone).toBe(true);
    expect(Object.keys(fake.heard)).toEqual(["clip-events-abc"]);
    expect(fake.tracked).toEqual([]);
    expect(onEventsJoined).toHaveBeenCalledOnce();
    expect(onStatus).toHaveBeenLastCalledWith("live");
    fake.heard["clip-events-abc"]?.deleted?.({});
    expect(onMessage).toHaveBeenCalledWith({ event: "deleted", payload: {} });
    expect(channel.send({ event: "changed", payload: {} })).toBe(false);
    expect(channel.sendDirect(END)).toBe(false);
    // No device on the clip's channel: no typing to show, no badge to ask a grant for.
    channel.noteTyping();
    await channel.ensureOwnerBadge();
    expect(fake.sent).toEqual([]);
    expect(requested).toHaveLength(1);
  });

  it("reports offline while the events channel is down, and live once it joins again", async () => {
    const { onStatus, onEventsJoined } = await connect([eventsAlone()], { eventsJoin: false });
    expect(onStatus).toHaveBeenLastCalledWith("connecting");
    fake.joined["clip-events-abc"]?.("ended");
    expect(onStatus).toHaveBeenLastCalledWith("offline");
    fake.joined["clip-events-abc"]?.("joined");
    expect(onStatus).toHaveBeenLastCalledWith("live");
    expect(onEventsJoined).toHaveBeenCalledOnce();
  });

  it("reports the server's limit that ended the events channel", async () => {
    const { onStatus } = await connect([eventsAlone()], { eventsJoin: false });
    fake.joined["clip-events-abc"]?.("siteSpent");
    expect(onStatus).toHaveBeenLastCalledWith("siteSpent");
  });

  it("stops hearing once closed, and asks the next token of a grant running low", async () => {
    const low = { ...eventsAlone(), expiresAt: Math.floor(Date.now() / 1000) };
    const { channel, onStatus, requested } = await connect([low, eventsAlone()]);
    await fake.token?.();
    expect(requested).toHaveLength(2);
    channel.close();
    expect(fake.closed).toBe(1);
    fake.joined["clip-events-abc"]?.("ended");
    expect(onStatus).not.toHaveBeenCalledWith("offline");
  });
});

describe("connectClipChannel's transport", () => {
  it("starts loading the transport before it asks for the first grant", async () => {
    let preloadsAtGrant = -1;
    await connectClipChannel({
      grant: async () => {
        preloadsAtGrant = fake.preloads;
        return grant(null);
      },
      presenceKey: "me",
      device: "Test browser",
      maxDevices: 2,
      onMessage: vi.fn(),
      onEventsJoined: vi.fn(),
      onDirect: vi.fn(),
      onDevices: vi.fn(),
      onStatus: vi.fn(),
    });
    expect(preloadsAtGrant).toBe(1);
  });

  it("starts loading the transport when asked to ahead", async () => {
    await preloadRealtime();
    expect(fake.preloads).toBe(1);
  });

  it("puts this device's presence on the clip's channel, and none on the events channel", async () => {
    await connect([grant(null)]);
    expect(fake.options).toEqual({
      "clip-abc": { presenceKey: "me" },
      "clip-events-abc": undefined,
    });
  });
});

describe("the transport NEXT_PUBLIC_REALTIME_DRIVER picks", () => {
  const connectOnce = () =>
    connectClipChannel({
      grant: async () => {
        throw new Error("No grant is asked for before the transport is configured");
      },
      presenceKey: "me",
      device: "Test browser",
      maxDevices: 2,
      onMessage: vi.fn(),
      onEventsJoined: vi.fn(),
      onDirect: vi.fn(),
      onDevices: vi.fn(),
      onStatus: vi.fn(),
    });

  it("is our realtime server's for copypaste, the only one loaded", async () => {
    setClientConfig({
      basePath: "",
      realtimeDriver: "copypaste",
      realtimeUrl: "ws://localhost:27101",
    });
    await preloadRealtime();
    expect(fake.copypastePreloads).toBe(1);
    expect(fake.preloads).toBe(0);
    await expect(connectOnce()).rejects.toThrow("The copypaste transport was configured");
    expect(fake.loaded).toEqual(["copypaste", "copypaste"]);
  });

  it("is Supabase's for supabase, the only one loaded", async () => {
    await preloadRealtime();
    await connect([grant(null)]);
    expect(fake.loaded).toEqual(["supabase", "supabase"]);
    expect(fake.copypastePreloads).toBe(0);
  });

  it("preloads without rejecting, even a transport whose preload throws", async () => {
    const throwing = {
      ...COPYPASTE_CLIENT,
      preload: () => {
        throw new Error("preload failed");
      },
    };
    createRealtimeClients({ copypaste: async () => throwing })();
    await expect(preloadRealtimeClient("copypaste")).resolves.toBeUndefined();
  });

  // The page's fake channel (fake-realtime's liveSyncMisconfigured) rejects as these do.
  it.each([
    ["a server with no driver", { ...SUPABASE, realtimeDriver: "pusher" }, EVERY_CLIENT],
    ["a server without its settings", { basePath: "", realtimeDriver: "copypaste" }, EVERY_CLIENT],
    ["a server the host doesn't install", SUPABASE, { copypaste: EVERY_CLIENT.copypaste }],
    [
      "a server whose URL is no websocket origin",
      { basePath: "", realtimeDriver: "copypaste", realtimeUrl: "https://rt.example" },
      EVERY_CLIENT,
    ],
  ])("rejects as set up wrong on %s", async (_, config, clients) => {
    setClientConfig(config);
    createRealtimeClients(clients)();
    await expect(connectOnce()).rejects.toBeInstanceOf(LiveSyncSetupError);
  });

  it("is our realtime server's for copypaste, given the server's URL", async () => {
    setClientConfig({ basePath: "", realtimeDriver: "copypaste" });
    await expect(connectOnce()).rejects.toThrow("Missing the realtime server's URL");
  });

  it("is none on a host that runs without live sync: nothing loaded, no grant asked", async () => {
    // Its database's project is no realtime server of its.
    setClientConfig({ ...SUPABASE, realtimeDriver: "none" });
    expect(hostRunsLiveSync()).toBe(false);
    await preloadRealtime();
    // `connectOnce`'s grant throws another error if asked.
    await expect(connectOnce()).rejects.toBeInstanceOf(NoLiveSyncError);
    expect(fake.loaded).toEqual([]);
    expect(fake.preloads).toBe(0);
  });

  it("watches nothing as a reader on a host that runs without live sync, asking no grant", async () => {
    setClientConfig({ ...SUPABASE, realtimeDriver: "none" });
    const grant = vi.fn();
    const watching = watchAsReader({
      grant,
      onMessage: vi.fn(),
      onEventsJoined: vi.fn(),
      onStatus: vi.fn(),
    });
    await expect(watching).rejects.toBeInstanceOf(NoLiveSyncError);
    expect(grant).not.toHaveBeenCalled();
    expect(fake.loaded).toEqual([]);
  });

  it.each([
    ["a driver with its settings", SUPABASE],
    ["a driver without its settings", { basePath: "", realtimeDriver: "copypaste" }],
    // Wrong, not off: it fails where the channel connects, which reports it.
    ["a name no transport has", { ...SUPABASE, realtimeDriver: "pusher" }],
  ])("counts a host as running live sync on %s", (_, config) => {
    setClientConfig(config);
    expect(hostRunsLiveSync()).toBe(true);
  });

  it("is none for a name no transport has: preloading skips it, connecting says why", async () => {
    setClientConfig({ ...SUPABASE, realtimeDriver: "pusher" });
    await preloadRealtime();
    expect({ preloads: fake.preloads, copypastePreloads: fake.copypastePreloads }).toEqual({
      preloads: 0,
      copypastePreloads: 0,
    });
    await expect(connectOnce()).rejects.toThrow(
      "The realtime driver must be one of supabase, copypaste, none",
    );
  });

  it.each([
    [{ copypaste: EVERY_CLIENT.copypaste }, "(copypaste)"],
    [{}, "(none)"],
  ])(
    "is none for a server the host doesn't install: preloading skips it, connecting says why %s",
    async (clients, listed) => {
      createRealtimeClients(clients)();
      await preloadRealtime();
      expect({ preloads: fake.preloads, loaded: fake.loaded }).toEqual({ preloads: 0, loaded: [] });
      await expect(connectOnce()).rejects.toThrow(
        `NEXT_PUBLIC_REALTIME_DRIVER is supabase, which this host doesn't install ${listed}`,
      );
    },
  );

  it("is none before the host renders its transports, connecting says how to give them", async () => {
    vi.resetModules();
    (await import("#/shared/config")).setClientConfig(SUPABASE);
    const fresh = await import("./realtime");
    // The class of the registry just made, which the fresh module throws.
    const setupError = (await import("@copypaste/client/live-sync-settings")).LiveSyncSetupError;
    const connecting = fresh.connectClipChannel({
      grant: vi.fn(),
      presenceKey: "me",
      device: "Test browser",
      maxDevices: 2,
      onMessage: vi.fn(),
      onEventsJoined: vi.fn(),
      onDirect: vi.fn(),
      onDevices: vi.fn(),
      onStatus: vi.fn(),
    });
    await expect(connecting).rejects.toBeInstanceOf(setupError);
    await expect(connecting).rejects.toThrow(
      "No realtime clients: render createRealtimeClients' component",
    );
  });
});

describe("connectClipChannel's token", () => {
  const NOW_MS = 1_800_000_000_000;
  const expiringIn = (seconds: number): RealtimeGrant => ({
    ...grant(null),
    expiresAt: NOW_MS / 1000 + seconds,
  });
  const next: RealtimeGrant = { ...grant(null), token: "token-2" };

  it.each([
    ["exactly the margin", TOKEN_REFRESH_MARGIN_SECONDS, 1, "token"],
    ["less than the margin", TOKEN_REFRESH_MARGIN_SECONDS - 1, 2, "token-2"],
  ])("with %s left, asks for %i grant(s) and gives %s", async (_case, left, grants, token) => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW_MS });
    const { requested } = await connect([expiringIn(left), next]);
    expect(requested).toHaveLength(grants);
    await expect(defined(fake.token ?? undefined)()).resolves.toBe(token);
  });

  it("publishes the badge a grant taken before the join brings, once it joins", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW_MS });
    const badge = { exp: 1, sig: "sig" };
    await connect([expiringIn(TOKEN_REFRESH_MARGIN_SECONDS - 1), { ...next, ownerBadge: badge }], {
      join: false,
    });
    expect(fake.tracked).toEqual([]);
    fake.join?.("joined");
    expect(fake.tracked).toHaveLength(1);
    expect(defined(fake.tracked[0]).ownerBadge).toEqual(badge);
  });

  it.each([
    ["the same badge, none", null, 1],
    ["a new badge", { exp: 1, sig: "sig" }, 2],
  ])("publishes again when a refreshed grant brings %s", async (_case, badge, tracks) => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW_MS });
    await connect([expiringIn(3600), { ...next, ownerBadge: badge }]);
    vi.setSystemTime(NOW_MS + (3600 - TOKEN_REFRESH_MARGIN_SECONDS + 1) * 1000);
    await expect(defined(fake.token ?? undefined)()).resolves.toBe("token-2");
    expect(fake.tracked).toHaveLength(tracks);
  });
});

describe("connectClipChannel's devices", () => {
  /** Another device "a", its presence carrying a badge the tests' server signed. */
  async function ownerPeer() {
    const peer = await generateDeviceKey();
    return [
      {
        joinedAt: 1,
        device: "Peer",
        deviceKey: peer.publicKey,
        ownerBadge: signBadge("a", peer.publicKey),
        presence_ref: "r1",
      },
    ];
  }

  it("checks another device's owner badge with the first grant's server key", async () => {
    await connect([{ ...grant(null), ownerKey: serverJwk }]);
    fake.presence = { a: await ownerPeer(), me: meta(5) };
    await fake.sync?.();
    await vi.waitFor(() => expect(fake.sent).toContain("owner-challenge"));
  });

  it("checks badges with the server key a later grant brings", async () => {
    const other: RealtimeGrant = { ...grant({ exp: 1, sig: "sig" }), ownerKey: serverJwk };
    const { channel } = await connect([grant(null), other]);
    await channel.ensureOwnerBadge();
    fake.presence = { a: await ownerPeer(), me: meta(5) };
    await fake.sync?.();
    await vi.waitFor(() => expect(fake.sent).toContain("owner-challenge"));
  });

  it("challenges no badge its server key didn't sign", async () => {
    await connect([grant(null)]);
    fake.presence = { a: await ownerPeer(), me: meta(5) };
    await fake.sync?.();
    expect(fake.sent).not.toContain("owner-challenge");
  });

  it.each([
    ["holding a badge, its presence taken", { exp: 1, sig: "sig" }, true, true],
    ["holding no badge", null, true, false],
    ["its presence refused", { exp: 1, sig: "sig" }, false, false],
  ])("answers an owner challenge %s: %s", async (_case, badge, taken, answers) => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    fake.trackResults = [taken];
    await connect([grant(badge)]);
    await vi.waitFor(() => expect(fake.tracked).toHaveLength(1));
    fake.presence = { me: meta(5) };
    await fake.sync?.();
    await fake.heard["clip-abc"]?.["owner-challenge"]?.({ key: "me", ref: "r5", nonce: "n1" });
    expect(fake.sent.includes("owner-proof")).toBe(answers);
  });

  it("answers no owner challenge while the server hasn't yet taken its presence", async () => {
    fake.trackHeld = new Promise<boolean>(() => {});
    await connect([grant({ exp: 1, sig: "sig" })]);
    fake.presence = { me: meta(5) };
    await fake.sync?.();
    await fake.heard["clip-abc"]?.["owner-challenge"]?.({ key: "me", ref: "r5", nonce: "n1" });
    expect(fake.sent).not.toContain("owner-proof");
  });

  it("publishes its presence no more once the server took it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await connect([grant(null)]);
    await vi.advanceTimersByTimeAsync(TRACK_RETRY_MS);
    expect(fake.tracked).toHaveLength(1);
  });

  it("sends nothing about itself before the clip's channel is joined", async () => {
    const { channel } = await connect([grant(null)], { join: false });
    channel.noteTyping();
    expect(fake.sent).toEqual([]);
  });

  it("tells the others it is typing once joined", async () => {
    const { channel } = await connect([grant(null)]);
    channel.noteTyping();
    expect(fake.sent).toEqual(["typing"]);
  });

  it("shows another device typing when it says so", async () => {
    const { onDevices } = await live();
    fake.presence = { a: meta(1), me: meta(5) };
    await fake.sync?.();
    fake.heard["clip-abc"]?.typing?.({ key: "a" });
    await vi.waitFor(() =>
      expect(onDevices).toHaveBeenLastCalledWith(
        expect.arrayContaining([expect.objectContaining({ key: "a", typing: true })]),
      ),
    );
  });

  it("forgets who was typing when the channel drops", async () => {
    const { onDevices } = await live();
    fake.presence = { a: meta(1), me: meta(5) };
    await fake.sync?.();
    fake.heard["clip-abc"]?.typing?.({ key: "a" });
    fake.join?.("ended");
    fake.join?.("joined");
    await fake.sync?.();
    expect(onDevices).toHaveBeenLastCalledWith(
      expect.arrayContaining([expect.objectContaining({ key: "a", typing: false })]),
    );
  });

  it("lists the devices at each sync, going live once", async () => {
    const { onDevices, onStatus } = await live();
    fake.presence = { a: meta(1), me: meta(5) };
    await fake.sync?.();
    expect(onDevices).toHaveBeenLastCalledWith(
      expect.arrayContaining([expect.objectContaining({ key: "a" })]),
    );
    fake.joined["clip-events-abc"]?.("joined");
    expect(statusCount(onStatus, "live")).toBe(1);
  });

  it("hears no message whose payload isn't one", async () => {
    const { onMessage } = await live();
    fake.heard["clip-abc"]?.update?.("not an update");
    expect(onMessage).not.toHaveBeenCalled();
  });
});

describe("connectClipChannel, closed", () => {
  it("sends no message, and lists no device, once closed", async () => {
    const { channel, onDevices } = await live();
    fake.presence = { a: meta(1), me: meta(5) };
    await fake.sync?.();
    const listed = onDevices.mock.calls.length;
    channel.close();
    expect(channel.send({ event: "changed", payload: {} })).toBe(false);
    await fake.heard["clip-abc"]?.typing?.({ key: "a" });
    expect(fake.sent).toEqual([]);
    expect(onDevices).toHaveBeenCalledTimes(listed);
  });

  it("hears its events channel join no more once closed", async () => {
    const { channel, onEventsJoined } = await live();
    channel.close();
    fake.joined["clip-events-abc"]?.("joined");
    expect(onEventsJoined).toHaveBeenCalledTimes(1);
  });
});
