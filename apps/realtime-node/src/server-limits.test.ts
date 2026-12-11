import { createPrivateKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { signRealtimeToken } from "@copypaste/protocol/server";
import { publicJwkOf } from "@copypaste/protocol/settings";
import { BROADCAST_PATH, CLOSE_CODES, HEALTH_PATH } from "@copypaste/protocol/wire";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WebSocket } from "ws";
import { startRealtimeServer, TOLD_AT_ONCE } from "./server.ts";
import { createTokenVerifier } from "./token.ts";
import type { UsageLimits } from "./usage.ts";

// What the server holds each client address, and all of them, to, over real sockets.

const LOOPBACK = "127.0.0.1";
const SECRET = "s".repeat(32);
const HEADER = "x-forwarded-for";
const ME = "203.0.113.7";
const OTHER = "203.0.113.8";
const TOPICS = { topic: "clip-a", eventsTopic: "clip-events-a", watchTopic: null };
/** How often a test's server logs its stats: often, so a test sees a line soon. */
const TEST_STATS_MS = 50;

async function setup(
  limits: Partial<UsageLimits>,
  { statsMs, addressHeader = HEADER }: { statsMs?: number; addressHeader?: string | null } = {},
) {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...privateKey.export({ format: "jwk" }), kid: randomUUID() };
  const signingKey = { jwk, key: createPrivateKey({ key: jwk, format: "jwk" }) };
  const server = await startRealtimeServer({
    port: 0,
    host: LOOPBACK,
    verify: await createTokenVerifier(publicJwkOf(JSON.stringify(jwk))),
    serverSecret: SECRET,
    addressHeader,
    limits: { addressConnections: null, addressDailyBytes: null, dailyBytes: null, ...limits },
    ...(statsMs === undefined ? {} : { statsMs }),
  });
  onTestFinished(() => server.close());
  const origin = `${LOOPBACK}:${server.port}`;
  const { token } = await signRealtimeToken(TOPICS, signingKey);

  /** A connection from `address`, as the proxy names it: what it hears, and how it ends. */
  const from = (address: string) => {
    const raw = new WebSocket(`ws://${origin}`, { headers: { [HEADER]: address } });
    onTestFinished(() => raw.terminate());
    const heard: { type: string }[] = [];
    raw.on("message", (data) => heard.push(JSON.parse(String(data)) as { type: string }));
    raw.on("error", () => {});
    const ended = new Promise<number>((resolve) => {
      raw.once("close", resolve);
      raw.once("unexpected-response", (_, response) => resolve(response.statusCode ?? 0));
    });
    const say = (message: object) => raw.send(JSON.stringify(message));
    const hears = (type: string) =>
      vi.waitFor(() => expect(heard.map((m) => m.type)).toContain(type));
    /** Resolves once the server answers what this connection sent: it is served. */
    const served = async () => {
      if (raw.readyState === WebSocket.CONNECTING) await new Promise((r) => raw.once("open", r));
      say({ type: "heartbeat", ref: 1 });
      await hears("heartbeat");
    };
    const joined = async () => {
      await served();
      say({ type: "auth", token });
      say({ type: "join", topic: "clip-a" });
      await hears("joined");
    };
    return { raw, heard, ended, say, served, joined };
  };
  const broadcast = (text: string) => ({
    type: "broadcast",
    topic: "clip-a",
    event: "update",
    payload: { text },
  });
  return { from, origin, broadcast };
}

describe("the connections one address may hold", () => {
  it("are so many, one more told why it is refused, and another's untouched", async () => {
    const { from } = await setup({ addressConnections: 2 });
    const first = from(ME);
    await first.served();
    await from(ME).served();
    expect(await from(ME).ended).toBe(CLOSE_CODES.addressFull);
    await from(OTHER).served();

    first.raw.close();
    await first.ended;
    // The server's side of that close ends in its own time.
    await vi.waitFor(() => from(ME).served());
  });

  it("are counted by the last entry of the header, the proxy's own", async () => {
    const { from } = await setup({ addressConnections: 1 });
    await from(`198.51.100.1, ${ME}`).served();
    expect(await from(`198.51.100.2, ${ME}`).ended).toBe(CLOSE_CODES.addressFull);
  });

  it("are refused without a reason past those told at once, so telling costs little", async () => {
    const { from } = await setup({ addressConnections: 1 });
    await from(ME).served();
    // One told and closed makes room to tell the next.
    for (let i = 0; i < TOLD_AT_ONCE + 5; i++) {
      expect(await from(ME).ended).toBe(CLOSE_CODES.addressFull);
    }
    // Each reads nothing of the close it is sent, so the server still holds it.
    const asked = Array.from({ length: TOLD_AT_ONCE + 5 }, () => {
      const client = from(ME);
      client.raw.once("open", () => client.raw.pause());
      return client;
    });
    const refusals = await Promise.all(
      asked.map(
        ({ raw, ended }) =>
          new Promise<number | "told">((resolve) => {
            raw.once("open", () => resolve("told"));
            void ended.then(resolve);
          }),
      ),
    );
    expect(refusals.filter((r) => r === "told")).toHaveLength(TOLD_AT_ONCE);
    expect(refusals.filter((r) => r === 503)).toHaveLength(5);
    await from(OTHER).served();
  });
});

describe("what is sent in a day on one address's account", () => {
  it("ends its connections alone once spent, and refuses it more", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { from, broadcast } = await setup({ addressDailyBytes: 20_000 });
    const me = from(ME);
    const mine = from(ME);
    const other = from(OTHER);
    await Promise.all([me.joined(), mine.served(), other.joined()]);
    me.say(broadcast("x".repeat(20_000)));
    expect(await me.ended).toBe(CLOSE_CODES.addressSpent);
    expect(await mine.ended).toBe(CLOSE_CODES.addressSpent);
    expect(warned).not.toHaveBeenCalled();
    // The message that spent the last of it still reached who it was for, on the sender's account.
    expect(other.heard.map((m) => m.type)).toContain("broadcast");
    expect(await from(ME).ended).toBe(CLOSE_CODES.addressSpent);
    expect(other.raw.readyState).toBe(WebSocket.OPEN);
    await from(OTHER).served();
  });

  it("sends no one what a device sent past the message that spent it", async () => {
    const { from, broadcast } = await setup({ addressDailyBytes: 20_000 });
    const me = from(ME);
    const mine = from(ME);
    const other = from(OTHER);
    await Promise.all([me.joined(), mine.joined(), other.joined()]);
    // All at once: the server reads several before it handles the first.
    const large = broadcast("x".repeat(20_000));
    for (let i = 0; i < 10; i++) for (const sender of [me, mine]) sender.say(large);
    expect(await me.ended).toBe(CLOSE_CODES.addressSpent);
    other.say({ type: "heartbeat", ref: 2 });
    await vi.waitFor(() => expect(other.heard).toContainEqual({ type: "heartbeat", ref: 2 }));
    expect(other.heard.filter((m) => m.type === "broadcast")).toHaveLength(1);
  });

  it("counts the pings it answers, each once", async () => {
    const { from } = await setup({ addressDailyBytes: 5_000 });
    const me = from(ME);
    await me.served();
    const pongs: string[] = [];
    me.raw.on("pong", (data) => pongs.push(String(data)));
    me.raw.ping("a");
    me.raw.ping("b");
    await me.served();
    await vi.waitFor(() => expect(pongs).toContain("b"));
    expect(pongs).toEqual(["a", "b"]);
    for (let i = 0; i < 50; i++) me.raw.ping("x".repeat(100));
    expect(await me.ended).toBe(CLOSE_CODES.addressSpent);
  });
});

describe("what the server sends in a day in all", () => {
  it("ends every address's connections once one spends the last of it", async () => {
    const { from, broadcast } = await setup({ dailyBytes: 20_000 });
    const [me, other, away] = [from(ME), from(OTHER), from("192.0.2.1")];
    await Promise.all([me.joined(), other.joined(), away.served()]);
    me.say(broadcast("x".repeat(20_000)));
    const ends = await Promise.all([me.ended, other.ended, away.ended]);
    expect(ends).toEqual(Array(3).fill(CLOSE_CODES.siteSpent));
  });

  it("tells everyone why without a header that names them apart", async () => {
    const { from, broadcast } = await setup({ dailyBytes: 20_000 }, { addressHeader: null });
    const [me, other] = [from(ME), from(OTHER)];
    await Promise.all([me.joined(), other.joined()]);
    me.say(broadcast("x".repeat(20_000)));
    await me.ended;
    // All at once, more than one network would be told.
    const refused = Array.from({ length: 2 * TOLD_AT_ONCE }, () => from(ME).ended);
    expect(new Set(await Promise.all(refused))).toEqual(new Set([CLOSE_CODES.siteSpent]));
  });

  it("ends every connection once spent, logs it, refuses more, and still answers over HTTP", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { from, origin } = await setup(
      { dailyBytes: 20_000 },
      { addressHeader: null, statsMs: TEST_STATS_MS },
    );
    const [a, b] = [from(ME), from(OTHER)];
    await Promise.all([a.joined(), b.joined()]);
    const announced = await fetch(`http://${origin}${BROADCAST_PATH}`, {
      method: "POST",
      headers: { authorization: `Bearer ${SECRET}` },
      body: JSON.stringify({
        topic: "clip-a",
        event: "saved",
        payload: { text: "x".repeat(20_000) },
      }),
    });
    expect(announced.status).toBe(204);
    expect(await a.ended).toBe(CLOSE_CODES.siteSpent);
    expect(await b.ended).toBe(CLOSE_CODES.siteSpent);
    expect(await from("192.0.2.1").ended).toBe(CLOSE_CODES.siteSpent);
    expect((await fetch(`http://${origin}${HEALTH_PATH}`)).status).toBe(200);

    const lines = [...warned.mock.calls].map(([line]) => JSON.parse(String(line)) as object);
    expect(lines).toEqual([expect.objectContaining({ "event.name": "realtime_day_spent" })]);
    await vi.waitFor(() =>
      expect(info.mock.calls.map(([line]) => JSON.parse(String(line)) as object)).toContainEqual(
        expect.objectContaining({
          "event.name": "realtime_stats",
          "realtime.connections": 0,
          "realtime.channels": 0,
          "realtime.connections_stopped_site_spent": 3,
        }),
      ),
    );
  });
});

describe("a connection with no address in the header the host names", () => {
  it.each([
    ["counted where the host names one", HEADER, 2],
    ["not counted where it names none", null, 0],
  ])("is %s", async (_case, addressHeader, count) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { from } = await setup({}, { addressHeader, statsMs: TEST_STATS_MS });
    const devices = [from("unknown"), from(""), from(ME)];
    await Promise.all(devices.map((device) => device.served()));
    await vi.waitFor(() =>
      expect(info.mock.calls.map(([line]) => JSON.parse(String(line)) as object)).toContainEqual(
        expect.objectContaining({
          "event.name": "realtime_stats",
          "realtime.connections": 3,
          "realtime.connections_without_address": count,
        }),
      ),
    );
  });
});
