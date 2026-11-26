// @vitest-environment jsdom
import type { TransportConnection } from "@copypaste/client/realtime";
import { defined } from "@copypaste/vitest-config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The realtime-js client the transport makes, and what it was asked to do. */
const realtime = vi.hoisted(() => ({
  made: [] as {
    url: string;
    options: {
      params: unknown;
      accessToken: () => Promise<string>;
      reconnectAfterMs: (tries: number) => number;
    };
  }[],
  /** Each channel made: its topic, config and the handlers the transport gave it. */
  channels: [] as {
    topic: string;
    config: unknown;
    on: [string, { event: string }, (message: { payload: unknown }) => unknown][];
    subscribe: ((status: string) => void) | null;
    /** The channel object realtime-js handed the transport. */
    handle?: object;
  }[],
  calls: [] as string[],
  trackAnswer: "ok",
  /** While set, `setAuth` finishes only once this settles. */
  authHeld: null as Promise<void> | null,
  presence: { me: [{ presence_ref: "r1" }] } as Record<string, unknown[]>,
}));

vi.mock("@supabase/realtime-js", () => ({
  RealtimeClient: class {
    private options: { accessToken: () => Promise<string> };
    pendingHeartbeatRef = null;
    constructor(url: string, options: (typeof realtime.made)[number]["options"]) {
      this.options = options;
      realtime.made.push({ url, options });
    }
    async setAuth() {
      const token = await this.options.accessToken();
      await realtime.authHeld;
      realtime.calls.push(`setAuth ${token}`);
    }
    isConnected() {
      realtime.calls.push("isConnected");
      return true;
    }
    connect() {}
    async sendHeartbeat() {}
    channel(topic: string, { config }: { config: unknown }) {
      const made = {
        topic,
        config,
        on: [] as never[],
        subscribe: null,
      } as (typeof realtime.channels)[number];
      realtime.channels.push(made);
      return (made.handle = {
        on(type: string, filter: { event: string }, hear: (m: { payload: unknown }) => unknown) {
          made.on.push([type, filter, hear]);
        },
        subscribe(callback: (status: string) => void) {
          made.subscribe = callback;
        },
        async track(payload: unknown) {
          realtime.calls.push(`track ${JSON.stringify(payload)}`);
          return realtime.trackAnswer;
        },
        async send(message: unknown) {
          realtime.calls.push(`send ${JSON.stringify(message)}`);
        },
        presenceState: () => realtime.presence,
      });
    }
    async removeChannel(channel: unknown) {
      const topic = realtime.channels.find((made) => made.handle === channel)?.topic;
      realtime.calls.push(`removeChannel ${String(topic)}`);
    }
    disconnect() {
      realtime.calls.push("disconnect");
    }
  },
}));

const { supabaseRealtimeClient } = await import("./client.ts");

beforeEach(() => {
  realtime.made = [];
  realtime.channels = [];
  realtime.calls = [];
  realtime.trackAnswer = "ok";
  realtime.authHeld = null;
});

/** Connections a test opened and didn't close itself, each closed after it. */
const open: TransportConnection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

/** The project these tests connect to. */
const SETTINGS = { url: "https://example.supabase.co", publishableKey: "sb_publishable_key" };

async function connect(token = async () => "token") {
  const connection = await supabaseRealtimeClient.configure(SETTINGS)(token);
  open.push(connection);
  return connection;
}

describe("supabaseRealtimeClient", () => {
  it("connects to the project's Realtime with its publishable key, authenticated before any join", async () => {
    const token = vi.fn(async () => "token");
    await connect(token);
    expect(realtime.made).toEqual([
      {
        url: "wss://example.supabase.co/realtime/v1",
        options: {
          params: { apikey: "sb_publishable_key" },
          accessToken: token,
          reconnectAfterMs: expect.any(Function),
        },
      },
    ]);
    expect(realtime.calls).toEqual(["setAuth token"]);
  });

  it.each([
    [1, [2_000, 4_000, 8_000, 10_000, 10_000]],
    [0, [1_000, 2_000, 4_000, 5_000, 5_000]],
  ])(
    "waits as long as the copypaste transport before each reconnect, at a jitter of %d",
    async (jitter, delays) => {
      vi.spyOn(Math, "random").mockReturnValue(jitter);
      await connect();
      const { options } = defined(realtime.made[0]);
      // realtime-js counts its tries from 1.
      expect(delays.map((_, i) => options.reconnectAfterMs(i + 1))).toEqual(delays);
    },
  );

  it("resolves only once the token is set, so no join goes out as anon", async () => {
    let release = () => {};
    realtime.authHeld = new Promise<void>((done) => (release = done));
    const token = vi.fn(async () => "token");
    let connected = false;
    const connecting = connect(token).then(() => (connected = true));
    await vi.waitFor(() => expect(token).toHaveBeenCalledTimes(1));
    expect(connected).toBe(false);
    release();
    await connecting;
    expect(realtime.calls).toEqual(["setAuth token"]);
  });

  it("joins private channels, which never echo this device's own broadcasts", async () => {
    const connection = await connect();
    connection.channel("clip-abc", { presenceKey: "me" });
    connection.channel("clip-events-abc");
    expect(realtime.channels.map(({ topic, config }) => ({ topic, config }))).toEqual([
      {
        topic: "clip-abc",
        config: { private: true, broadcast: { self: false }, presence: { key: "me" } },
      },
      { topic: "clip-events-abc", config: { private: true, broadcast: { self: false } } },
    ]);
  });

  it.each([
    ["SUBSCRIBED", ["joined"]],
    ["CHANNEL_ERROR", ["ended"]],
    ["TIMED_OUT", ["ended"]],
    ["CLOSED", ["ended"]],
    ["SOMETHING_NEW", []],
  ])("reports a join that realtime-js reports %s as %j", async (status, reported) => {
    const channel = (await connect()).channel("clip-abc");
    const onStatus = vi.fn();
    channel.join(onStatus);
    defined(defined(realtime.channels[0]).subscribe ?? undefined)(status);
    expect(onStatus.mock.calls.map(([joinStatus]: unknown[]) => joinStatus)).toEqual(reported);
  });

  it("hears a broadcast's payload, and each presence state with what its handler returns", async () => {
    const channel = (await connect()).channel("clip-abc", { presenceKey: "me" });
    const heard = vi.fn();
    channel.onBroadcast("update", heard);
    channel.onPresenceSync((state) => ({ handled: state }));
    const [broadcast, sync] = defined(realtime.channels[0]).on;
    expect(broadcast?.slice(0, 2)).toEqual(["broadcast", { event: "update" }]);
    broadcast?.[2]({ payload: { text: "hi" } });
    expect(heard).toHaveBeenCalledWith({ text: "hi" });
    expect(sync?.slice(0, 2)).toEqual(["presence", { event: "sync" }]);
    expect(sync?.[2]({ payload: null })).toEqual({ handled: realtime.presence });
  });

  it.each([
    ["ok", true],
    ["timed out", false],
    ["error", false],
  ])("reports a presence realtime-js answers %j as tracked: %s", async (answer, tracked) => {
    const channel = (await connect()).channel("clip-abc", { presenceKey: "me" });
    realtime.trackAnswer = answer;
    await expect(channel.track({ device: "x" })).resolves.toBe(tracked);
  });

  it("sends a broadcast of the event and its payload", async () => {
    const channel = (await connect()).channel("clip-abc");
    channel.send("update", { text: "hi" });
    expect(realtime.calls.at(-1)).toBe(
      `send ${JSON.stringify({ type: "broadcast", event: "update", payload: { text: "hi" } })}`,
    );
  });

  it("leaves every channel, disconnects and stops checking the connection on close", async () => {
    const connection = await connect();
    connection.channel("clip-abc", { presenceKey: "me" });
    connection.channel("clip-events-abc");
    open.splice(open.indexOf(connection), 1);
    connection.close();
    expect(realtime.calls.slice(1)).toEqual([
      "removeChannel clip-abc",
      "removeChannel clip-events-abc",
      "disconnect",
    ]);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(realtime.calls).not.toContain("isConnected");
  });

  it("checks the connection when the tab is shown again, until closed", async () => {
    await connect();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(realtime.calls).toContain("isConnected");
  });
});
