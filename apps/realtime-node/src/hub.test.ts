import {
  applyPresenceDiff,
  AUTH_WAIT_MS,
  CLOSE_CODES,
  type ClientFrame,
  DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  FRAME_BUDGET,
  MAX_FRAME_BYTES,
  MAX_PRESENCE_BYTES,
  type PresenceState,
  type ServerFrame,
} from "@copypaste/protocol/wire";
import { describe, expect, it, vi } from "vitest";
import { costOf, createHub, FRAME_OVERHEAD_BYTES, type Grant } from "./hub.ts";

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

function setup({ maxChannelMembers }: { maxChannelMembers?: number } = {}) {
  vi.useFakeTimers({ now: NOW_S * 1000 });
  let refs = 0;
  const hub = createHub({
    verify: async (token) => GRANTS[token] ?? null,
    newRef: () => `ref-${++refs}`,
    ...(maxChannelMembers === undefined ? {} : { maxChannelMembers }),
  });
  /** A connection: what it was sent, how it was closed, and a way to send it a message. */
  const connect = () => {
    const sent: ServerFrame[] = [];
    const closes: number[] = [];
    /** What was sent on this connection's account, in bytes. */
    const account = { spent: 0 };
    const pongs: string[] = [];
    const ping = (data: string) => connection.pinged(Buffer.from(data));
    const connection = hub.connect({
      send: (frame) => sent.push(JSON.parse(frame) as ServerFrame),
      pong: (data) => pongs.push(String(data)),
      close: (code) => closes.push(code),
      spend: (bytes) => (account.spent += bytes),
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
    return {
      sent,
      closes,
      account,
      pongs,
      ping,
      say,
      of,
      presence,
      closed: () => connection.closed(),
    };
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

describe("whose account a message is sent on", () => {
  const cost = (message: ServerFrame) => costOf(JSON.stringify(message));

  it("costs a frame its bytes in UTF-8 and what the network adds", () => {
    expect(costOf("é")).toBe(2 + FRAME_OVERHEAD_BYTES);
  });

  it("is the sender's for what it broadcasts, once for each device that hears it", async () => {
    const { connect } = setup();
    const peers = [];
    for (let i = 0; i < 3; i++) peers.push(await joinedOn(connect, "token-a", "clip-a"));
    for (const peer of peers) peer.account.spent = 0;
    const [sender, ...others] = peers;
    const message = { topic: "clip-a", event: "update", payload: { update: "u" } };
    await sender?.say({ type: "broadcast", ...message });
    expect(sender?.account.spent).toBe(2 * cost({ type: "broadcast", ...message }));
    expect(others.map((peer) => peer.account.spent)).toEqual([0, 0]);
  });

  it("is each device's own for what the app's server announces", async () => {
    const { hub, connect } = setup();
    const peers = [
      await joinedOn(connect, "token-a", "clip-events-a"),
      await joinedOn(connect, "token-a", "clip-events-a"),
    ];
    for (const peer of peers) peer.account.spent = 0;
    hub.broadcast("clip-events-a", "saved", { version: 2 });
    const each = cost({
      type: "broadcast",
      topic: "clip-events-a",
      event: "saved",
      payload: { version: 2 },
    });
    expect(peers.map((peer) => peer.account.spent)).toEqual([each, each]);
  });

  it("is the connection's own for what answers it", async () => {
    const { connect } = setup();
    const peer = connect();
    await peer.say({ type: "auth", token: "token-a" });
    await peer.say({ type: "heartbeat", ref: 1 });
    expect(peer.account.spent).toBe(cost({ type: "heartbeat", ref: 1 }));
  });

  it("is the connection's own for its pings, taken from its budget of frames", () => {
    const { connect } = setup();
    const peer = connect();
    for (let i = 0; i < FRAME_BUDGET.frames.burst; i++) peer.ping("p");
    expect(peer.pongs).toHaveLength(FRAME_BUDGET.frames.burst);
    expect(peer.account.spent).toBe(FRAME_BUDGET.frames.burst * costOf("p"));
    expect(peer.closes).toEqual([]);
    peer.ping("p");
    peer.ping("p");
    expect(peer.closes).toEqual([CLOSE_CODES.rateExceeded]);
    expect(peer.pongs).toHaveLength(FRAME_BUDGET.frames.burst);
  });

  it("is the one's that came or left for the presence it changed, after it closed too", async () => {
    const { connect } = setup();
    const stays = await joinedOn(connect, "token-a", "clip-a");
    const leaves = await joinedOn(connect, "token-a", "clip-a", "k");
    await leaves.say({ type: "track", topic: "clip-a", ref: 1, payload: {} });
    stays.account.spent = leaves.account.spent = 0;
    leaves.closed();
    const [left] = stays.of("presence-diff").slice(-1);
    expect(left?.joins).toEqual({});
    expect(leaves.account.spent).toBe(left && cost(left));
    expect(stays.account.spent).toBe(0);
  });
});

describe("a presence's size", () => {
  /** A payload whose JSON is `bytes` long. */
  const payloadOf = (bytes: number) => ({ device: "x".repeat(bytes - '{"device":""}'.length) });

  it("is tracked at the largest, and refused one byte past it", async () => {
    const { connect } = setup();
    const watcher = await joinedOn(connect, "token-a", "clip-a");
    const peer = await joinedOn(connect, "token-a", "clip-a", "k");
    const largest = payloadOf(MAX_PRESENCE_BYTES);
    expect(Buffer.byteLength(JSON.stringify(largest))).toBe(MAX_PRESENCE_BYTES);
    await peer.say({ type: "track", topic: "clip-a", ref: 1, payload: largest });
    await peer.say({
      type: "track",
      topic: "clip-a",
      ref: 2,
      payload: payloadOf(MAX_PRESENCE_BYTES + 1),
    });
    expect(peer.of("tracked")).toEqual([
      { type: "tracked", ref: 1, ok: true },
      { type: "tracked", ref: 2, ok: false },
    ]);
    // The others still hold what it tracked before, and heard of nothing since.
    expect(watcher.presence("clip-a")).toEqual({ k: [{ ...largest, presence_ref: "ref-1" }] });
    expect(watcher.of("presence-diff")).toHaveLength(1);
  });

  it("counts bytes, not characters", async () => {
    const { connect } = setup();
    const peer = await joinedOn(connect, "token-a", "clip-a", "k");
    // Half the characters of the largest, each two bytes, and one more.
    const device = "é".repeat((MAX_PRESENCE_BYTES - '{"device":""}'.length + 1) / 2 + 1);
    await peer.say({ type: "track", topic: "clip-a", ref: 1, payload: { device } });
    expect(peer.of("tracked")).toEqual([{ type: "tracked", ref: 1, ok: false }]);
  });
});

describe("a full channel", () => {
  it("refuses one more member, which hears nothing there, until one leaves", async () => {
    const { hub, connect } = setup({ maxChannelMembers: 2 });
    const first = await joinedOn(connect, "token-a", "clip-a", "k1");
    const second = await joinedOn(connect, "token-a", "clip-a", "k2");
    const third = await joinedOn(connect, "token-a", "clip-a", "k3");
    expect(second.of("joined")).toEqual([{ type: "joined", topic: "clip-a" }]);
    expect(third.sent).toEqual([{ type: "ended", topic: "clip-a" }]);
    await first.say({ type: "broadcast", topic: "clip-a", event: "update", payload: {} });
    await third.say({ type: "track", topic: "clip-a", ref: 1, payload: {} });
    await third.say({ type: "broadcast", topic: "clip-a", event: "update", payload: {} });
    expect(third.of("broadcast")).toEqual([]);
    expect(third.of("tracked")).toEqual([{ type: "tracked", ref: 1, ok: false }]);
    expect(second.of("broadcast")).toHaveLength(1);
    expect(second.of("presence-diff")).toEqual([]);
    expect(hub.stats()).toMatchObject({ largestChannel: 2, refusedJoins: 1 });

    first.closed();
    await third.say({ type: "join", topic: "clip-a", presenceKey: "k3" });
    expect(third.of("joined")).toEqual([{ type: "joined", topic: "clip-a" }]);
    expect(hub.stats()).toMatchObject({ largestChannel: 2, refusedJoins: 1 });
  });

  it("still answers a member that joins it again, and holds each channel on its own", async () => {
    const { hub, connect } = setup({ maxChannelMembers: 1 });
    const member = await joinedOn(connect, "token-a", "clip-a");
    await member.say({ type: "join", topic: "clip-a" });
    await member.say({ type: "join", topic: "clip-events-a" });
    const other = await joinedOn(connect, "token-b", "clip-b");
    expect(member.of("joined").map(({ topic }) => topic)).toEqual([
      "clip-a",
      "clip-a",
      "clip-events-a",
    ]);
    expect(other.of("joined")).toHaveLength(1);
    expect(hub.stats()).toMatchObject({ channels: 3, largestChannel: 1, refusedJoins: 0 });
  });

  it("holds the default number of members when told no other", async () => {
    const { connect } = setup();
    for (let i = 0; i < DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS; i++) {
      const peer = await joinedOn(connect, "token-a", "clip-a");
      expect(peer.of("joined"), `member ${i}`).toHaveLength(1);
    }
    expect((await joinedOn(connect, "token-a", "clip-a")).of("joined")).toEqual([]);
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

  it("close a connection for good once it sends past its budget of frames", async () => {
    const { hub, connect } = setup();
    const listener = await joinedOn(connect, "token-a", "clip-a");
    const flooder = await joinedOn(connect, "token-a", "clip-a");
    const update: ClientFrame = {
      type: "broadcast",
      topic: "clip-a",
      event: "update",
      payload: {},
    };
    // Its token and its join came out of the same budget.
    const left = FRAME_BUDGET.frames.burst - 2;
    for (let i = 0; i < left; i++) await flooder.say(update);
    expect(flooder.closes).toEqual([]);
    expect(listener.of("broadcast")).toHaveLength(left);

    await flooder.say(update);
    expect(flooder.closes).toEqual([CLOSE_CODES.rateExceeded]);
    expect(listener.of("broadcast")).toHaveLength(left);
    expect(hub.stats()).toMatchObject({ channels: 1, largestChannel: 1, closedOverBudget: 1 });

    // Nothing it sends after is handled, at once or whatever time passes, nor closes it again.
    await flooder.say(update);
    expect(flooder.closes).toEqual([CLOSE_CODES.rateExceeded]);
    expect(hub.stats().closedOverBudget).toBe(1);
    vi.advanceTimersByTime(60_000);
    await flooder.say(update);
    expect(listener.of("broadcast")).toHaveLength(left);
    expect(flooder.closes).toEqual([CLOSE_CODES.rateExceeded]);
    expect(hub.stats().closedOverBudget).toBe(1);
  });

  it("take a frame again once the budget fills one, on a connection of its own budget", async () => {
    const { connect } = setup();
    const peer = connect();
    const other = connect();
    for (let i = 0; i < FRAME_BUDGET.frames.burst; i++) {
      await peer.say({ type: "heartbeat", ref: i });
    }
    vi.advanceTimersByTime(1000 / FRAME_BUDGET.frames.perSecond);
    await peer.say({ type: "heartbeat", ref: -1 });
    await other.say({ type: "heartbeat", ref: -2 });
    expect(peer.closes).toEqual([]);
    expect(peer.of("heartbeat")).toHaveLength(FRAME_BUDGET.frames.burst + 1);
    expect(other.of("heartbeat")).toEqual([{ type: "heartbeat", ref: -2 }]);
  });

  it("close a connection once it sends past its budget of bytes, counted as UTF-8", async () => {
    const { connect } = setup();
    const listener = await joinedOn(connect, "token-a", "clip-a");
    const flooder = await joinedOn(connect, "token-a", "clip-a");
    // Two bytes a character: each frame weighs the largest a server takes, in half its length.
    const text = "é".repeat(MAX_FRAME_BYTES / 2 - 100);
    const largest: ClientFrame = {
      type: "broadcast",
      topic: "clip-a",
      event: "update",
      payload: { text },
    };
    expect(JSON.stringify(largest).length).toBeLessThan(MAX_FRAME_BYTES / 2);
    expect(Buffer.byteLength(JSON.stringify(largest))).toBeLessThan(MAX_FRAME_BYTES);
    // A burst holds this many of them, beside its token and its join, and not one more.
    const fit = FRAME_BUDGET.bytes.burst / MAX_FRAME_BYTES;
    for (let i = 0; i < fit; i++) await flooder.say(largest);
    expect(flooder.closes).toEqual([]);
    await flooder.say(largest);
    expect(flooder.closes).toEqual([CLOSE_CODES.rateExceeded]);
    expect(listener.of("broadcast")).toHaveLength(fit);
  });

  it("are refused past the budget before they queue behind a token still being checked", async () => {
    const { connect } = setup();
    const peer = connect();
    void peer.say({ type: "auth", token: "token-a" });
    for (let i = 0; i < FRAME_BUDGET.frames.burst; i++)
      void peer.say({ type: "heartbeat", ref: i });
    // Closed as the frame came, with every frame before it still waiting for the token's check.
    expect(peer.closes).toEqual([CLOSE_CODES.rateExceeded]);
    expect(peer.sent).toEqual([]);
    await peer.say({ type: "heartbeat", ref: -1 });
    expect(peer.sent).toEqual([]);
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
    const connection = hub.connect({
      send: () => {},
      pong: () => {},
      close: (code) => closes.push(code),
      spend: () => {},
    });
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
    // Its payload, to measure it, the `tracked` reply to the device, and what each member gets.
    ["a change of presence", { type: "track", topic: "clip-a", ref: 1, payload: {} }, 3, 4],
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
    const refused = { closedOverBudget: 0, refusedJoins: 0 };
    expect(hub.stats()).toEqual({ connections: 0, channels: 0, largestChannel: 0, ...refused });
    const first = await joinedOn(connect, "token-a", "clip-a");
    await joinedOn(connect, "token-a", "clip-a");
    await joinedOn(connect, "token-b", "clip-b");
    const waiting = connect(); // not yet signed in, but open
    expect(hub.stats()).toEqual({ connections: 4, channels: 2, largestChannel: 2, ...refused });
    first.closed();
    waiting.closed();
    expect(hub.stats()).toEqual({ connections: 2, channels: 2, largestChannel: 1, ...refused });
  });
});
