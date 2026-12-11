// @vitest-environment jsdom
import { createPrivateKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { connect } from "node:net";
import {
  type JoinStatus,
  type PresenceState,
  type TransportConnection,
} from "@copypaste/client/realtime";
import { signRealtimeToken } from "@copypaste/protocol/server";
import { publicJwkOf } from "@copypaste/protocol/settings";
import {
  BROADCAST_PATH,
  CLOSE_CODES,
  FRAME_BUDGET,
  HEALTH_PATH,
  MAX_FRAME_BYTES,
} from "@copypaste/protocol/wire";
import { copypasteRealtimeClient } from "@copypaste/realtime/copypaste/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WebSocket } from "ws";
import { startRealtimeServer } from "./server.ts";
import { createTokenVerifier } from "./token.ts";

// The browser's `copypaste` transport against the real server, over real sockets: the contract
// `RealtimeTransport` (@copypaste/client) states, as the live-sync logic relies on it.

/** Where the tests listen and connect: an address no other process takes beside them. */
const LOOPBACK = "127.0.0.1";
const SECRET = "s".repeat(32);
/** Half-frames sent in a burst: fewer than what may wait for a connection by default holds. */
const BURST_FRAMES = 24;
/** The devices that send them, each fewer than its budget of bytes takes at once. */
const BURST_SENDERS = 4;
/** How long a test's server gives a connection it closed: not the server's own second. */
const TEST_CLOSE_GRACE_MS = 250;
/** How often a test's server logs its stats: often, so a test sees a line soon after it joins. */
const TEST_STATS_MS = 50;
const A = { topic: "clip-a", eventsTopic: "clip-events-a", watchTopic: null };
const B = { topic: "clip-b", eventsTopic: "clip-events-b", watchTopic: null };

async function setup({
  pingMs,
  maxBufferedBytes,
  statsMs,
  maxConnections,
  closeGraceMs,
}: {
  pingMs?: number;
  maxBufferedBytes?: number;
  statsMs?: number;
  maxConnections?: number;
  closeGraceMs?: number;
} = {}) {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...privateKey.export({ format: "jwk" }), kid: randomUUID() };
  const signingKey = { jwk, key: createPrivateKey({ key: jwk, format: "jwk" }) };
  const server = await startRealtimeServer({
    port: 0,
    host: LOOPBACK,
    verify: await createTokenVerifier(publicJwkOf(JSON.stringify(jwk))),
    serverSecret: SECRET,
    ...(pingMs === undefined ? {} : { pingMs }),
    ...(maxBufferedBytes === undefined ? {} : { maxBufferedBytes }),
    ...(statsMs === undefined ? {} : { statsMs }),
    ...(maxConnections === undefined ? {} : { maxConnections }),
    ...(closeGraceMs === undefined ? {} : { closeGraceMs }),
  });
  onTestFinished(() => server.close());
  const origin = `http://${LOOPBACK}:${server.port}`;
  const wsUrl = `ws://${LOOPBACK}:${server.port}`;
  // ws's client has the browser's API; Node's own WebSocket can't fire jsdom's events.
  vi.stubGlobal("WebSocket", WebSocket);

  /** A device connected with a token for `topics`, or with `token` as it is. */
  const device = async (topics: typeof A, token?: string) => {
    const signed = token ?? (await signRealtimeToken(topics, signingKey)).token;
    const connection: TransportConnection = await copypasteRealtimeClient.configure({ url: wsUrl })(
      async () => signed,
    );
    onTestFinished(() => connection.close());
    return connection;
  };

  /** Joins `topic` on `connection`, resolving with its first status. */
  const join = (connection: TransportConnection, topic: string, presenceKey?: string) => {
    const channel = connection.channel(topic, presenceKey ? { presenceKey } : undefined);
    const heard: [string, unknown][] = [];
    const states: PresenceState[] = [];
    channel.onBroadcast("update", (payload) => heard.push(["update", payload]));
    channel.onBroadcast("saved", (payload) => heard.push(["saved", payload]));
    channel.onPresenceSync((state) => states.push(state));
    const status = new Promise<JoinStatus>((resolve) => channel.join(resolve));
    return { channel, heard, states, status };
  };

  const post = (path: string, init: RequestInit = {}) => fetch(`${origin}${path}`, init);
  const announce = (body: unknown, secret = SECRET) =>
    post(BROADCAST_PATH, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const signed = async (topics: typeof A) => (await signRealtimeToken(topics, signingKey)).token;
  return { device, join, post, announce, signed, origin, wsUrl };
}

/** A server on a free port, closed after the test. */
async function setupPort() {
  const server = await startRealtimeServer({
    port: 0,
    host: LOOPBACK,
    verify: async () => null,
    serverSecret: SECRET,
  });
  onTestFinished(() => server.close());
  return server;
}

/**
 * How a raw connection to `wsUrl` starts: "open", or the status the server refuses it with. An
 * open one is dropped after the test.
 */
function opening(wsUrl: string) {
  const raw = new WebSocket(wsUrl);
  onTestFinished(() => raw.terminate());
  const outcome = new Promise<"open" | number>((resolve) => {
    raw.once("open", () => resolve("open"));
    raw.once("unexpected-response", (_, response) => resolve(response.statusCode ?? 0));
    // ws reports a refusal as an error too, once no one takes the response.
    raw.once("error", () => {});
  });
  return { raw, outcome };
}

/** The close code a socket gets when the other end drops it without a close frame. */
const ABNORMAL_CLOSURE = 1006;

/** The next turn of the event loop, where real sockets' events come in. */
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Waits until `check` holds, checked each turn of the event loop, as real sockets respond in their
 * own time: with no budget of its own, which a busy machine outruns, but the test's timeout.
 */
async function until(check: () => boolean) {
  while (!check()) await nextTurn();
}

describe("the realtime server, through the copypaste transport", () => {
  it("logs what it holds every statsMs, counts only", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { device, join } = await setup({ statsMs: TEST_STATS_MS });
    await join(await device(A), A.topic).status;
    await vi.waitFor(() => {
      const lines = info.mock.calls.map(([line]) => JSON.parse(String(line)) as object);
      expect(lines).toContainEqual(
        expect.objectContaining({
          "event.name": "realtime_stats",
          "realtime.connections": 1,
          "realtime.channels": 1,
          "realtime.largest_channel_members": 1,
        }),
      );
    });
    expect(info.mock.calls.join("\n")).not.toContain(A.topic);
  });

  it("joins a token's channels and ends any other", async () => {
    const { device, join } = await setup();
    const connection = await device(A);
    expect(await join(connection, "clip-a").status).toBe("joined");
    expect(await join(connection, "clip-events-a").status).toBe("joined");
    expect(await join(connection, "clip-b").status).toBe("ended");
  });

  it("lists every connection under its key, each tracking with a new presence_ref", async () => {
    const { device, join } = await setup();
    const one = join(await device(A), "clip-a", "shared");
    const two = join(await device(A), "clip-a", "shared");
    await Promise.all([one.status, two.status]);
    expect(await one.channel.track({ device: "one" })).toBe(true);
    expect(await two.channel.track({ device: "two" })).toBe(true);
    await until(() => (one.states.at(-1)?.shared?.length ?? 0) === 2);
    const refs = (one.states.at(-1)?.shared ?? []).map(
      (meta) => (meta as { presence_ref: string }).presence_ref,
    );
    expect(new Set(refs).size).toBe(2);

    expect(await one.channel.track({ device: "one again" })).toBe(true);
    await until(() =>
      (one.states.at(-1)?.shared ?? []).some(
        (meta) => (meta as { device: string }).device === "one again",
      ),
    );
    const again = (one.states.at(-1)?.shared ?? []).map(
      (meta) => (meta as { presence_ref: string }).presence_ref,
    );
    expect(again.filter((ref) => !refs.includes(ref))).toHaveLength(1);
  });

  it("delivers a device's broadcast to the others on its channel, not back to it", async () => {
    const { device, join } = await setup();
    const sender = join(await device(A), "clip-a");
    const peer = join(await device(A), "clip-a");
    const elsewhere = join(await device(B), "clip-b");
    await Promise.all([sender.status, peer.status, elsewhere.status]);
    sender.channel.send("update", { u: 1 });
    await until(() => peer.heard.length === 1);
    expect(peer.heard).toEqual([["update", { u: 1 }]]);
    expect(sender.heard).toEqual([]);
    expect(elsewhere.heard).toEqual([]);
  });

  it("drops a device's presence once its connection closes", async () => {
    const { device, join } = await setup();
    const stays = join(await device(A), "clip-a", "k1");
    const goingConnection = await device(A);
    const goes = join(goingConnection, "clip-a", "k2");
    await Promise.all([stays.status, goes.status]);
    await stays.channel.track({ device: "stays" });
    await goes.channel.track({ device: "goes" });
    await until(() => Object.keys(stays.states.at(-1) ?? {}).length === 2);
    goingConnection.close();
    await until(() => Object.keys(stays.states.at(-1) ?? {}).join() === "k1");
    expect(stays.states.at(-1)).toEqual({
      k1: [{ device: "stays", presence_ref: expect.any(String) }],
    });
  });

  it("refuses to start on a port already in use", async () => {
    const { port } = await setupPort();
    await expect(
      startRealtimeServer({ port, host: LOOPBACK, verify: async () => null, serverSecret: SECRET }),
    ).rejects.toThrow(/EADDRINUSE/);
  });

  it("holds its port on the address it was given, which no other server then takes", async () => {
    const { port } = await setupPort();
    const other = createServer();
    const listening = new Promise<void>((resolve, reject) => {
      other.once("error", reject);
      other.listen(port, LOOPBACK, () => resolve());
    });
    onTestFinished(() => void other.close());
    await expect(listening).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  it("closes, ending the connections still open", async () => {
    const server = await startRealtimeServer({
      port: 0,
      host: LOOPBACK,
      verify: async () => null,
      serverSecret: SECRET,
    });
    const raw = new WebSocket(`ws://${LOOPBACK}:${server.port}`);
    await new Promise((resolve) => raw.once("open", resolve));
    const closed = new Promise((resolve) => raw.once("close", resolve));
    await server.close();
    await closed;
    expect(raw.readyState).toBe(WebSocket.CLOSED);
  });

  it("refuses a connection past the most it holds, until one goes, and logs how many", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { wsUrl, origin } = await setup({ maxConnections: 2, statsMs: TEST_STATS_MS });
    const first = opening(wsUrl);
    const second = opening(wsUrl);
    expect(await Promise.all([first.outcome, second.outcome])).toEqual(["open", "open"]);
    expect(await opening(wsUrl).outcome).toBe(503);
    // Refusing takes none of what it holds, and it still answers over HTTP.
    expect((await fetch(`${origin}${HEALTH_PATH}`)).status).toBe(200);

    const gone = new Promise((resolve) => first.raw.once("close", resolve));
    first.raw.close();
    await gone;
    // The server's side of that close ends in its own time.
    let outcome: "open" | number = 503;
    let refused = 1;
    while (outcome !== "open") {
      outcome = await opening(wsUrl).outcome;
      if (outcome !== "open") refused += 1;
    }
    expect(await opening(wsUrl).outcome).toBe(503);
    refused += 1;
    await vi.waitFor(() => {
      const lines = info.mock.calls.map(([line]) => JSON.parse(String(line)) as object);
      expect(lines).toContainEqual(
        expect.objectContaining({
          "event.name": "realtime_stats",
          "realtime.connections": 2,
          "realtime.connections_refused": refused,
        }),
      );
    });
  });

  it.each(["//", "//a:b", "/\\"])("stays up when asked for %s, which is no URL", async (target) => {
    const { origin } = await setup();
    const socket = connect(Number(new URL(origin).port), LOOPBACK);
    onTestFinished(() => void socket.destroy());
    const answer = new Promise<string>((resolve) => socket.once("data", (d) => resolve(String(d))));
    socket.write(`GET ${target} HTTP/1.1\r\nHost: x\r\n\r\n`);
    expect(await answer).toMatch(/^HTTP\/1\.1 404 /);
    expect((await fetch(`${origin}${HEALTH_PATH}?x=1`)).status).toBe(200);
  });

  it("stays up when a connection it refuses is reset as it answers", async () => {
    const { wsUrl, origin } = await setup({ maxConnections: 1 });
    await opening(wsUrl).outcome;
    const { port } = new URL(origin);
    const upgrade =
      `GET / HTTP/1.1\r\nHost: ${LOOPBACK}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
      "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n";
    // Each asks to upgrade and resets at once: the server's answer finds some already gone. An
    // error no one hears would fail this test as an uncaught one.
    await Promise.all(
      Array.from({ length: 50 }, async () => {
        const socket = connect(Number(port), LOOPBACK);
        await new Promise((resolve) => socket.once("connect", resolve));
        socket.write(upgrade);
        socket.resetAndDestroy();
      }),
    );
    // Its answers to them are behind it once it answers a request made after.
    expect((await fetch(`${origin}${HEALTH_PATH}`)).status).toBe(200);
    expect(await opening(wsUrl).outcome).toBe(503);
  });

  it("holds nothing of a connection it refused, though that one never closes its end", async () => {
    const server = await startRealtimeServer({
      port: 0,
      host: LOOPBACK,
      verify: async () => null,
      serverSecret: SECRET,
      maxConnections: 1,
    });
    let closed = false;
    onTestFinished(async () => {
      if (!closed) await server.close();
    });
    const wsUrl = `ws://${LOOPBACK}:${server.port}`;
    await opening(wsUrl).outcome;
    // Half-open: it reads the refusal and its end, and never ends its own side.
    const refused = connect({ port: server.port, host: LOOPBACK, allowHalfOpen: true });
    onTestFinished(() => void refused.destroy());
    const answered = new Promise<string>((resolve) => {
      let answer = "";
      refused.on("data", (chunk) => (answer += String(chunk)));
      refused.once("end", () => resolve(answer));
    });
    refused.write(
      `GET / HTTP/1.1\r\nHost: ${LOOPBACK}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
        "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
    );
    expect(await answered).toMatch(/^HTTP\/1\.1 503 /);
    // A server closes only once every socket it holds is gone.
    await server.close();
    closed = true;
    expect(refused.writable).toBe(true);
  });

  it("drops a connection that never closes its end, closeGraceMs after closing it", async () => {
    // Only the server's wait on a fake clock: the sockets respond in their own time.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { device, join, wsUrl, signed } = await setup({
      maxConnections: 2,
      closeGraceMs: TEST_CLOSE_GRACE_MS,
    });
    const watcher = join(await device(A), "clip-a");
    await watcher.status;
    const { raw, outcome } = opening(wsUrl);
    await outcome;
    raw.send(JSON.stringify({ type: "auth", token: await signed(A) }));
    raw.send(JSON.stringify({ type: "join", topic: "clip-a", presenceKey: "raw" }));
    raw.send(JSON.stringify({ type: "track", topic: "clip-a", ref: 1, payload: {} }));
    await until(() => "raw" in (watcher.states.at(-1) ?? {}));

    // It stops reading, so it never reads the server's close, then sends what closes it.
    (raw as unknown as { _socket: { pause: () => void } })._socket.pause();
    raw.send("not a message");
    // Its presence gone: the server closed it, and still holds its socket.
    await until(() => !("raw" in (watcher.states.at(-1) ?? {})));
    expect(await opening(wsUrl).outcome).toBe(503);
    vi.advanceTimersByTime(TEST_CLOSE_GRACE_MS - 1);
    expect(await opening(wsUrl).outcome).toBe(503);

    vi.advanceTimersByTime(1);
    let admitted: "open" | number = 503;
    while (admitted !== "open") admitted = await opening(wsUrl).outcome;
    expect(admitted).toBe("open");
  });

  it("closes a connection that floods it, for good, and keeps the others", async () => {
    const { device, join, wsUrl, signed } = await setup();
    const listener = join(await device(A), "clip-a");
    await listener.status;
    const { raw, outcome } = opening(wsUrl);
    await outcome;
    const closed = new Promise<number>((resolve) => raw.once("close", resolve));
    raw.send(JSON.stringify({ type: "auth", token: await signed(A) }));
    raw.send(JSON.stringify({ type: "join", topic: "clip-a" }));
    const update = JSON.stringify({
      type: "broadcast",
      topic: "clip-a",
      event: "update",
      payload: {},
    });
    // A second's worth past the burst, should the sends themselves take a while.
    const flood = FRAME_BUDGET.frames.burst + FRAME_BUDGET.frames.perSecond;
    for (let i = 0; i < flood; i++) raw.send(update);
    expect(await closed).toBe(CLOSE_CODES.rateExceeded);
    // Each one it took before the budget ran out reached the channel, and no more.
    expect(listener.heard.length).toBeLessThan(flood);
    expect(await join(await device(A), "clip-a").status).toBe("joined");
  });

  it("ends every channel for good when the token is refused", async () => {
    const { device, join } = await setup();
    const connection = await device(A, "forged");
    expect(await join(connection, "clip-a").status).toBe("ended");
  });

  it("drops a connection that stops answering its pings", async () => {
    // Only the server's pings on a fake clock: the sockets respond in their own time.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const PING_MS = 1_000;
    const { wsUrl } = await setup({ pingMs: PING_MS });
    const answering = new WebSocket(wsUrl);
    const silent = new WebSocket(wsUrl, { autoPong: false });
    onTestFinished(() => {
      answering.terminate();
      silent.terminate();
    });
    let silentClosed = false;
    silent.once("close", () => (silentClosed = true));
    await Promise.all([answering, silent].map((s) => new Promise((r) => s.once("open", r))));
    const pinged = new Promise((resolve) => answering.once("ping", resolve));
    vi.advanceTimersByTime(PING_MS);
    await pinged;
    // A pong to a ping of its own: the server has read the pong it was sent before.
    const answered = new Promise((resolve) => answering.once("pong", resolve));
    answering.ping();
    await answered;
    expect(silentClosed).toBe(false);
    vi.advanceTimersByTime(PING_MS);
    await until(() => silentClosed);
    expect(answering.readyState).toBe(WebSocket.OPEN);
  });

  it("drops the presence of a connection cut without a word", async () => {
    const { device, join, wsUrl, signed } = await setup();
    const stays = join(await device(A), "clip-a", "k1");
    await stays.status;
    const raw = new WebSocket(wsUrl);
    onTestFinished(() => raw.terminate());
    await new Promise((resolve) => raw.once("open", resolve));
    raw.send(JSON.stringify({ type: "auth", token: await signed(A) }));
    raw.send(JSON.stringify({ type: "join", topic: "clip-a", presenceKey: "k2" }));
    raw.send(JSON.stringify({ type: "track", topic: "clip-a", ref: 1, payload: {} }));
    await until(() => Object.keys(stays.states.at(-1) ?? {}).join() === "k2");
    raw.terminate();
    await until(() => Object.keys(stays.states.at(-1) ?? {}).length === 0);
    expect(stays.states.at(-1)).toEqual({});
  });

  it("refuses an announcement whose body ends short, logs it, and stays up", async () => {
    const { origin, post } = await setup();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { hostname, port } = new URL(origin);
    // A raw socket that stops writing mid-body, yet still reads the response.
    const socket = connect({ host: hostname, port: Number(port) });
    onTestFinished(() => void socket.destroy());
    let answer = "";
    socket.on("data", (chunk) => (answer += String(chunk)));
    const ended = new Promise((resolve) => socket.once("end", resolve));
    socket.end(
      `POST ${BROADCAST_PATH} HTTP/1.1\r\nHost: ${hostname}\r\n` +
        `Authorization: Bearer ${SECRET}\r\nContent-Length: 1000\r\n\r\n{`,
    );
    await ended;
    // Node refuses the broken request itself, before the handler's own 500 could go.
    expect(answer).toMatch(/^HTTP\/1\.1 400 /);
    expect(logged).toHaveBeenCalledOnce();
    expect(String(logged.mock.calls[0]?.[0])).toContain("realtime_server_error");
    expect((await post(HEALTH_PATH)).status).toBe(200);
  });

  it("drops a connection whose frame it fails to handle, logs it, and stays up", async () => {
    const server = await startRealtimeServer({
      port: 0,
      host: LOOPBACK,
      verify: () => Promise.reject(new Error("The key store is down")),
      serverSecret: SECRET,
    });
    onTestFinished(() => server.close());
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const raw = new WebSocket(`ws://${LOOPBACK}:${server.port}`);
    onTestFinished(() => raw.terminate());
    await new Promise((resolve) => raw.once("open", resolve));
    const closed = new Promise<number>((resolve) => raw.once("close", resolve));
    raw.send(JSON.stringify({ type: "auth", token: "any" }));
    // Terminated, not closed with a code: the socket ends with none.
    expect(await closed).toBe(ABNORMAL_CLOSURE);
    expect(logged).toHaveBeenCalledOnce();
    expect(String(logged.mock.calls[0]?.[0])).toContain("realtime_server_error");
    const health = await fetch(`http://${LOOPBACK}:${server.port}${HEALTH_PATH}`);
    expect(health.status).toBe(200);
  });

  it("keeps a connection that reads late, while what waits for it stays within the default", async () => {
    const { device, join, wsUrl, signed } = await setup();
    const senders = [];
    for (let i = 0; i < BURST_SENDERS; i++) {
      const sender = join(await device(A), "clip-a");
      await sender.status;
      senders.push(sender);
    }
    const reader = new WebSocket(wsUrl);
    onTestFinished(() => reader.terminate());
    await new Promise((resolve) => reader.once("open", resolve));
    reader.send(JSON.stringify({ type: "auth", token: await signed(A) }));
    reader.send(JSON.stringify({ type: "join", topic: "clip-a" }));
    await new Promise((resolve) => reader.once("message", resolve));
    let closed = false;
    reader.once("close", () => (closed = true));
    let heard = 0;
    reader.on("message", (data) => {
      if ((JSON.parse(String(data)) as { type: string }).type === "broadcast") heard++;
    });
    // It stops reading while a burst comes, then reads it all.
    const socket = (reader as unknown as { _socket: { pause: () => void; resume: () => void } })
      ._socket;
    socket.pause();
    const text = "x".repeat(MAX_FRAME_BYTES / 2);
    expect((BURST_FRAMES / BURST_SENDERS + 1) * text.length).toBeLessThan(FRAME_BUDGET.bytes.burst);
    for (let i = 0; i < BURST_FRAMES; i++) {
      senders[i % BURST_SENDERS]?.channel.send("update", { text });
      await nextTurn();
    }
    socket.resume();
    await until(() => heard === BURST_FRAMES || closed);
    expect(closed).toBe(false);
    expect(heard).toBe(BURST_FRAMES);
  });

  it("drops a connection that stops reading, rather than queueing for it without end", async () => {
    const { announce, wsUrl, signed } = await setup({ maxBufferedBytes: 64 * 1024 });
    const reader = new WebSocket(wsUrl);
    onTestFinished(() => reader.terminate());
    await new Promise((resolve) => reader.once("open", resolve));
    reader.send(JSON.stringify({ type: "auth", token: await signed(A) }));
    reader.send(JSON.stringify({ type: "join", topic: "clip-a" }));
    await new Promise((resolve) => reader.once("message", resolve));
    let closed = false;
    let closeCode: number | null = null;
    reader.once("close", (code) => {
      closed = true;
      closeCode = code;
    });
    // Its socket stops reading: what the server sends piles up on the server's side.
    (reader as unknown as { _socket: { pause: () => void } })._socket.pause();
    // Announced by the app's server, which no budget holds back as it does a device.
    const text = "x".repeat(100 * 1024);
    for (let i = 0; i < 200 && !closed; i++) {
      await announce({ topic: "clip-a", event: "update", payload: { text } });
    }
    (reader as unknown as { _socket: { resume: () => void } })._socket.resume();
    await until(() => closed);
    // Cut, not closed with a code: a reader that stopped reading would never read a close frame.
    expect(closeCode).toBe(ABNORMAL_CLOSURE);
  });
});
