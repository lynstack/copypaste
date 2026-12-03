import { generateKeyPairSync, verify } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  REALTIME_TOKEN_TTL_SECONDS,
  signingKeyFrom,
  signRealtimeToken,
  type SigningKey,
} from "./realtime-token.ts";

const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

function testKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...privateKey.export({ format: "jwk" }), kid: "test-kid" };
  return { signingKey: { jwk, key: privateKey } as SigningKey, publicKey };
}

describe("signRealtimeToken", () => {
  const now = 1_800_000_000;
  const { signingKey, publicKey } = testKey();
  const topics = { topic: "clip-abc", eventsTopic: "clip-events-abc", watchTopic: null };
  const signed = signRealtimeToken(topics, signingKey, now);
  let token: string, expiresAt: number, header: string, payload: string, signature: string;
  beforeAll(async () => {
    ({ token, expiresAt } = await signed);
    [header = "", payload = "", signature = ""] = token.split(".");
  });

  it("is an ES256 JWT naming the signing key", () => {
    expect(decode(header)).toEqual({ alg: "ES256", kid: "test-kid", typ: "JWT" });
  });

  it("verifies with the public key (raw r||s signature, as JWS requires)", () => {
    const sig = Buffer.from(signature, "base64url");
    expect(sig).toHaveLength(64);
    const ok = verify(
      "sha256",
      Buffer.from(`${header}.${payload}`),
      {
        key: publicKey,
        dsaEncoding: "ieee-p1363",
      },
      sig,
    );
    expect(ok).toBe(true);
  });

  it("doesn't verify with another key", () => {
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey;
    const sig = Buffer.from(signature, "base64url");
    const data = Buffer.from(`${header}.${payload}`);
    expect(verify("sha256", data, { key: other, dsaEncoding: "ieee-p1363" }, sig)).toBe(false);
  });

  it("authorizes the clip's channel and its events channel, for an hour, as the live-sync role", () => {
    expect(decode(payload)).toEqual({
      iss: "copypaste",
      sub: "clip-abc",
      aud: "copypaste_live_sync",
      role: "copypaste_live_sync",
      clip_topic: "clip-abc",
      clip_events_topic: "clip-events-abc",
      iat: now,
      // An hour: .env.example tells the operator open devices rejoin within it.
      exp: now + 60 * 60,
    });
    expect(expiresAt).toBe(now + 60 * 60);
  });

  it("authorizes the events channel alone, without the clip's channel claim", async () => {
    const eventsOnly = { topic: null, eventsTopic: "clip-events-abc", watchTopic: null };
    const { token: alone } = await signRealtimeToken(eventsOnly, signingKey, now);
    expect(decode(alone.split(".")[1] ?? "")).toEqual({
      iss: "copypaste",
      sub: "clip-events-abc",
      aud: "copypaste_live_sync",
      role: "copypaste_live_sync",
      clip_events_topic: "clip-events-abc",
      iat: now,
      exp: now + 60 * 60,
    });
  });

  it("authorizes a channel to watch beside the events channel, naming it as the subject", async () => {
    const watching = { topic: null, eventsTopic: "clip-events-abc", watchTopic: "clip-abc" };
    const { token: watch } = await signRealtimeToken(watching, signingKey, now);
    expect(decode(watch.split(".")[1] ?? "")).toEqual({
      iss: "copypaste",
      sub: "clip-abc",
      aud: "copypaste_live_sync",
      role: "copypaste_live_sync",
      clip_events_topic: "clip-events-abc",
      clip_watch_topic: "clip-abc",
      iat: now,
      exp: now + 60 * 60,
    });
  });

  it("counts from the clock when no time is given", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: now * 1000 + 999 });
    const { expiresAt: fromClock } = await signRealtimeToken(topics, signingKey);
    expect(fromClock).toBe(now + REALTIME_TOKEN_TTL_SECONDS);
  });
});

describe("signingKeyFrom", () => {
  it("makes the key a JWK names, which signs tokens its public half verifies", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = { ...privateKey.export({ format: "jwk" }), kid: "from-jwk" };
    const signingKey = signingKeyFrom(jwk);
    expect(signingKey.jwk).toBe(jwk);
    const { token } = await signRealtimeToken(
      { topic: "a", eventsTopic: "b", watchTopic: null },
      signingKey,
    );
    const [header = "", payload = "", signature = ""] = token.split(".");
    const data = Buffer.from(`${header}.${payload}`);
    const sig = Buffer.from(signature, "base64url");
    expect(verify("sha256", data, { key: publicKey, dsaEncoding: "ieee-p1363" }, sig)).toBe(true);
  });
});
