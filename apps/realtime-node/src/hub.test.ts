import {
  applyPresenceDiff,
  AUTH_WAIT_MS,
  CLOSE_CODES,
  type ClientFrame,
  type PresenceState,
  type ServerFrame,
} from "@copypaste/protocol/wire";
import { describe, expect, it, vi } from "vitest";
import { createHub, type Grant } from "./hub.ts";

const NOW_S = 1_800_000_000;
const A = { topic: "clip-a", eventsTopic: "clip-events-a", watchTopic: null };
const B = { topic: "clip-b", eventsTopic: "clip-events-b", watchTopic: null };

/** Tokens the fake verifier knows: each names its grant; any other is refused. */
const GRANTS: Record<string, Grant> = {
  "token-a": { topics: A, expiresAt: NOW_S + 3600 },
  "token-a-later": { topics: A, expiresAt: NOW_S + 7200 },
  "token-b": { topics: B, expiresAt: NOW_S + 3600 },
  // A read-only link's: it watches clip-a's channel, unseen.
  "token-a-watch": {
    topics: { topic: null, eventsTopic: "clip-events-a", watchTopic: "clip-a" },
    expiresAt: NOW_S + 7200,
  },
};

function setup() {
  vi.useFakeTimers({ now: NOW_S * 1000 });
  let refs = 0;
  const hub = createHub({
    verify: async (token) => GRANTS[token] ?? null,
    newRef: () => `ref-${++refs}`,
  });
  /** A connection: what it was sent, how it was closed, and a way to send it a message. */
  const connect = () => {
    const sent: ServerFrame[] = [];
    const closes: number[] = [];
    const connection = hub.connect({
      send: (frame) => sent.push(JSON.parse(frame) as ServerFrame),
      close: (code) => closes.push(code),
    });
    const say = (message: ClientFrame | string) =>
      connection.receive(typeof message === "string" ? message : JSON.stringify(message));
    const of = <T extends ServerFrame["type"]>(type: T) =>
      sent.filter((m): m is Extract<ServerFrame, { type: T }> => m.type === type);
    /** `topic`'s presence as this connection knows it: its join's state, each diff applied. */
    const presence = (topic: string) =>
      sent.reduce<PresenceState>((state, m) => {
        if (m.type === "presence" && m.topic === topic) return m.state;
        if (m.type === "presence-diff" && m.topic === topic) return applyPresenceDiff(state, m);
        return state;
      }, {});
    return { sent, closes, say, of, presence, closed: () => connection.closed() };
  };
  return { hub, connect };
}

/** A connection with `token`, joined to `topic` under `presenceKey`. */
async function joinedOn(
  connect: ReturnType<typeof setup>["connect"],
  token: string,
  topic: string,
  presenceKey?: string,
) {
  const peer = connect();
  await peer.say({ type: "auth", token });
  await peer.say({ type: "join", topic, ...(presenceKey ? { presenceKey } : {}) });
  return peer;
}

// What the conformance suite checks over sockets (which channels a token admits, presence,
// what members hear, new tokens, bad frames, heartbeats) runs on this server in
// conformance.test.ts; these test what it can't reach: timers, queues, stats and fan-out.

describe("presence", () => {
  it("stops telling a member of the channel's presence once a new token lets it only watch", async () => {
    const { connect } = setup();
    const peer = await joinedOn(connect, "token-a", "clip-a");
    await peer.say({ type: "auth", token: "token-a-watch" });
    const other = await joinedOn(connect, "token-a", "clip-a", "other");
    await other.say({ type: "track", topic: "clip-a", ref: 1, payload: { device: "o" } });
    expect(peer.of("presence-diff")).toEqual([]);
    expect(peer.of("ended")).toEqual([]);
  });

  it.each([
    ["on the events channel, where it may not send", "clip-events-a", "k"],
    ["joined without a presence key", "clip-a", undefined],
  ])("refuses a track %s", async (_, topic, presenceKey) => {
    const { connect } = setup();
    const peer = await joinedOn(connect, "token-a", topic, presenceKey);
    await peer.say({ type: "track", topic, ref: 7, payload: { device: "x" } });
    expect(peer.of("tracked")).toEqual([{ type: "tracked", ref: 7, ok: false }]);
    expect(peer.of("presence").map(({ state }) => state)).toEqual([{}]);
    expect(peer.of("presence-diff")).toEqual([]);
  });
});

describe("broadcasts", () => {
  it("from a device never reach its events channel, which only the server sends on", async () => {
    const { hub, connect } = setup();
    const listener = await joinedOn(connect, "token-a", "clip-events-a");
    const forger = await joinedOn(connect, "token-a", "clip-events-a");
    await forger.say({ type: "broadcast", topic: "clip-events-a", event: "saved", payload: {} });
    expect(listener.of("broadcast")).toEqual([]);

    hub.broadcast("clip-events-a", "saved", { version: 2 });
    const heard = {
      type: "broadcast",
      topic: "clip-events-a",
      event: "saved",
      payload: { version: 2 },
    };
    expect(listener.of("broadcast")).toEqual([heard]);
    expect(forger.of("broadcast")).toEqual([heard]);
  });

  it("are dropped on a channel the sender never joined", async () => {
    const { connect } = setup();
    const listener = await joinedOn(connect, "token-a", "clip-a");
    const outsider = connect();
    await outsider.say({ type: "auth", token: "token-a" });
    await outsider.say({ type: "broadcast", topic: "clip-a", event: "update", payload: {} });
    expect(listener.of("broadcast")).toEqual([]);
  });
});

describe("tokens", () => {
  it("closes a connection whose token is refused, for good", async () => {
    const { hub, connect } = setup();
    const peer = await joinedOn(connect, "token-a", "clip-a");
    await peer.say({ type: "auth", token: "forged" });
    expect(peer.closes).toEqual([CLOSE_CODES.tokenRefused]);
    // The close itself ends every channel, on the browser's side.
    expect(peer.of("ended")).toEqual([]);
    expect(hub.stats().channels).toBe(0);
  });

  it("closes a connection that sends no valid token in time", async () => {
    const { connect } = setup();
    const peer = connect();
    vi.advanceTimersByTime(AUTH_WAIT_MS - 1);
    expect(peer.closes).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(peer.closes).toEqual([CLOSE_CODES.tokenRefused]);
  });

  it("closes a connection when its token expires, unless a newer one came", async () => {
    const { connect } = setup();
    const kept = await joinedOn(connect, "token-a", "clip-a");
    const lapsed = await joinedOn(connect, "token-a", "clip-a");
    await kept.say({ type: "auth", token: "token-a-later" });
    vi.advanceTimersByTime(3600 * 1000 - 1);
    expect(lapsed.closes).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(lapsed.closes).toEqual([CLOSE_CODES.tokenRefused]);
    expect(kept.closes).toEqual([]);
    vi.advanceTimersByTime(3600 * 1000);
    expect(kept.closes).toEqual([CLOSE_CODES.tokenRefused]);
  });
});

describe("frames", () => {
  it("drops what is still queued once the connection closed", async () => {
    const { hub, connect } = setup();
    const peer = connect();
    void peer.say({ type: "auth", token: "token-a" });
    const join = peer.say({ type: "join", topic: "clip-a" });
    peer.closed();
    await join;
    expect(peer.sent).toEqual([]);
    expect(hub.stats().channels).toBe(0);
  });

  it("ignores what is still queued once the connection closed, its token's timer included", async () => {
    const { connect } = setup();
    const peer = connect();
    const auth = peer.say({ type: "auth", token: "token-a" });
    peer.closed();
    await auth;
    vi.advanceTimersByTime(7200 * 1000);
    expect(peer.closes).toEqual([]);
  });

  it("stops waiting for a token once the connection closed", () => {
    const { connect } = setup();
    const peer = connect();
    peer.closed();
    vi.advanceTimersByTime(AUTH_WAIT_MS);
    expect(peer.closes).toEqual([]);
  });
});

describe("leaving", () => {
  it("stops a connection's broadcasts reaching the channel, telling it nothing", async () => {
    const { connect } = setup();
    const stays = await joinedOn(connect, "token-a", "clip-a");
    const leaves = await joinedOn(connect, "token-a", "clip-a");
    await leaves.say({ type: "leave", topic: "clip-a" });
    await leaves.say({ type: "broadcast", topic: "clip-a", event: "update", payload: {} });
    expect(stays.of("broadcast")).toEqual([]);
    expect(leaves.of("ended")).toEqual([]);
  });

  it("keeps the channel one for those who stay and those who join after", async () => {
    const { connect } = setup();
    const stays = await joinedOn(connect, "token-a", "clip-a");
    const leaves = await joinedOn(connect, "token-a", "clip-a");
    await leaves.say({ type: "leave", topic: "clip-a" });
    const joins = await joinedOn(connect, "token-a", "clip-a");
    await stays.say({ type: "broadcast", topic: "clip-a", event: "update", payload: {} });
    expect(joins.of("broadcast")).toHaveLength(1);
  });

  it("is a no-op on a channel never joined", async () => {
    const { connect } = setup();
    const peer = connect();
    await peer.say({ type: "auth", token: "token-a" });
    await peer.say({ type: "leave", topic: "clip-a" });
    expect(peer.sent).toEqual([]);
    expect(peer.closes).toEqual([]);
  });
});

describe("the server's broadcasts", () => {
  it("reach no one on a channel no one joined", async () => {
    const { hub, connect } = setup();
    const elsewhere = await joinedOn(connect, "token-b", "clip-events-b");
    expect(() => hub.broadcast("clip-events-a", "saved", {})).not.toThrow();
    expect(elsewhere.of("broadcast")).toEqual([]);
  });

  it("forgets a token whose check ends after the connection closed", async () => {
    vi.useFakeTimers({ now: NOW_S * 1000 });
    let release: (grant: Grant | null) => void = () => {};
    const hub = createHub({ verify: () => new Promise((resolve) => (release = resolve)) });
    const closes: number[] = [];
    const connection = hub.connect({ send: () => {}, close: (code) => closes.push(code) });
    const auth = connection.receive(JSON.stringify({ type: "auth", token: "token-a" }));
    await vi.advanceTimersByTimeAsync(0);
    connection.closed();
    release(GRANTS["token-a"] ?? null);
    await auth;
    await vi.advanceTimersByTimeAsync(7200 * 1000);
    expect(closes).toEqual([]);
  });
});

describe("presence as connections go", () => {
  it("tells the others nothing when one that never tracked leaves", async () => {
    const { connect } = setup();
    const stays = await joinedOn(connect, "token-a", "clip-a", "k1");
    const goes = await joinedOn(connect, "token-a", "clip-a", "k2");
    const before = stays.sent.length;
    await goes.say({ type: "leave", topic: "clip-a" });
    expect(stays.sent).toHaveLength(before);
  });

  it("lets the last one on a channel leave with its presence, and the channel go", async () => {
    const { hub, connect } = setup();
    const last = await joinedOn(connect, "token-a", "clip-a", "k1");
    await last.say({ type: "track", topic: "clip-a", ref: 1, payload: {} });
    const sent = last.sent.length;
    await last.say({ type: "leave", topic: "clip-a" });
    expect(last.sent).toHaveLength(sent);
    expect(hub.stats().channels).toBe(0);
  });
});

describe("fanning out", () => {
  /** Three connections on `clip-a`'s channel and its events channel, each with a presence key. */
  async function three(connect: ReturnType<typeof setup>["connect"]) {
    const peers = [];
    for (const key of ["k1", "k2", "k3"]) {
      const peer = await joinedOn(connect, "token-a", "clip-a", key);
      await peer.say({ type: "join", topic: "clip-events-a" });
      peers.push(peer);
    }
    return peers;
  }

  it.each([
    // The two others hear it.
    [
      "a device's broadcast",
      { type: "broadcast", topic: "clip-a", event: "update", payload: {} },
      1,
      2,
    ],
    // The `tracked` reply to the device, and the state each member gets.
    ["a change of presence", { type: "track", topic: "clip-a", ref: 1, payload: {} }, 2, 4],
  ] satisfies [string, ClientFrame, number, number][])(
    "encodes %s once, however many members it reaches",
    async (_, message, encodes, framesSent) => {
      const { connect } = setup();
      const peers = await three(connect);
      const before = peers.map(({ sent }) => sent.length);
      const frame = JSON.stringify(message);
      const encode = vi.spyOn(JSON, "stringify");
      await peers[0]?.say(frame);
      expect(encode).toHaveBeenCalledTimes(encodes);
      const sent = peers.map(({ sent }, i) => sent.length - (before[i] ?? 0));
      expect(sent.reduce((a, b) => a + b, 0)).toBe(framesSent);
    },
  );

  it("encodes the server's broadcast once, however many members it reaches", async () => {
    const { hub, connect } = setup();
    const peers = await three(connect);
    const encode = vi.spyOn(JSON, "stringify");
    hub.broadcast("clip-events-a", "saved", { version: 2 });
    expect(encode).toHaveBeenCalledTimes(1);
    expect(peers.map((peer) => peer.of("broadcast").length)).toEqual([1, 1, 1]);
  });
});

describe("stats", () => {
  it("counts the open connections, the channels in use and the largest one's members", async () => {
    const { hub, connect } = setup();
    expect(hub.stats()).toEqual({ connections: 0, channels: 0, largestChannel: 0 });
    const first = await joinedOn(connect, "token-a", "clip-a");
    await joinedOn(connect, "token-a", "clip-a");
    await joinedOn(connect, "token-b", "clip-b");
    const waiting = connect(); // not yet signed in, but open
    expect(hub.stats()).toEqual({ connections: 4, channels: 2, largestChannel: 2 });
    first.closed();
    waiting.closed();
    expect(hub.stats()).toEqual({ connections: 2, channels: 2, largestChannel: 1 });
  });
});
