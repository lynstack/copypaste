import { createPrivateKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { CLIP_TOPIC_CLAIM, REALTIME_TOKEN_ISSUER } from "@copypaste/protocol/claims";
import { signRealtimeToken } from "@copypaste/protocol/server";
import { publicJwkOf } from "@copypaste/protocol/settings";
import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { createTokenVerifier } from "./token.ts";

function signingKey() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...privateKey.export({ format: "jwk" }), kid: randomUUID() };
  return { jwk, key: createPrivateKey({ key: jwk, format: "jwk" }) };
}

const topics = { topic: "clip-a", eventsTopic: "clip-events-a", watchTopic: null };
const now = () => Math.floor(Date.now() / 1000);

describe("createTokenVerifier", () => {
  it("grants the channels of a token the app's server signed, until it expires", async () => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    const { token, expiresAt } = await signRealtimeToken(topics, key);
    expect(await verify(token)).toEqual({ topics, expiresAt });
  });

  it("grants the events channel alone to a token that names no clip channel", async () => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    const eventsOnly = { topic: null, eventsTopic: "clip-events-a", watchTopic: null };
    const { token, expiresAt } = await signRealtimeToken(eventsOnly, key);
    expect(await verify(token)).toEqual({ topics: eventsOnly, expiresAt });
  });

  it("grants a channel to watch beside the events channel", async () => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    const watching = { topic: null, eventsTopic: "clip-events-a", watchTopic: "clip-a" };
    const { token, expiresAt } = await signRealtimeToken(watching, key);
    expect(await verify(token)).toEqual({ topics: watching, expiresAt });
  });

  it("refuses a token signed with another key", async () => {
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(signingKey().jwk)));
    const { token } = await signRealtimeToken(topics, signingKey());
    expect(await verify(token)).toBeNull();
  });

  it("refuses an expired token", async () => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    const { token } = await signRealtimeToken(topics, key, now() - 2 * 60 * 60);
    expect(await verify(token)).toBeNull();
  });

  /** A token signed with `key` carrying `claims`, issued now for an hour unless they say. */
  const custom = (
    key: ReturnType<typeof signingKey>,
    claims: Record<string, unknown>,
    iss?: string,
  ) => {
    const jwt = new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid: key.jwk.kid })
      .setIssuedAt()
      .setExpirationTime("1h");
    return (iss === undefined ? jwt : jwt.setIssuer(iss)).sign(key.key);
  };

  it.each([
    ["another issuer", { clip_topic: "clip-a", clip_events_topic: "clip-events-a" }, "other"],
    ["no issuer", { clip_topic: "clip-a", clip_events_topic: "clip-events-a" }, undefined],
    ["no events channel", { [CLIP_TOPIC_CLAIM]: "clip-a" }, REALTIME_TOKEN_ISSUER],
    [
      "an empty channel",
      { clip_topic: "", clip_events_topic: "clip-events-a" },
      REALTIME_TOKEN_ISSUER,
    ],
    [
      "a channel that isn't text",
      { clip_topic: 1, clip_events_topic: "clip-events-a" },
      REALTIME_TOKEN_ISSUER,
    ],
    [
      "an empty channel to watch",
      { clip_watch_topic: "", clip_events_topic: "clip-events-a" },
      REALTIME_TOKEN_ISSUER,
    ],
  ])("refuses a token with %s", async (_, claims, iss) => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    expect(await verify(await custom(key, claims, iss))).toBeNull();
  });

  it("refuses a token with an empty events channel", async () => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    const claims = { clip_topic: "clip-a", clip_events_topic: "" };
    expect(await verify(await custom(key, claims, REALTIME_TOKEN_ISSUER))).toBeNull();
  });

  it("refuses a token that never expires", async () => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    const token = await new SignJWT({ clip_topic: "clip-a", clip_events_topic: "clip-events-a" })
      .setProtectedHeader({ alg: "ES256", kid: key.jwk.kid })
      .setIssuer(REALTIME_TOKEN_ISSUER)
      .sign(key.key);
    expect(await verify(token)).toBeNull();
  });

  it("ignores Supabase's role and audience", async () => {
    const key = signingKey();
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(key.jwk)));
    const token = await custom(
      key,
      { clip_topic: "clip-a", clip_events_topic: "clip-events-a", role: "anon", aud: "other" },
      REALTIME_TOKEN_ISSUER,
    );
    expect((await verify(token))?.topics).toEqual(topics);
  });

  it("refuses what isn't a token", async () => {
    const verify = await createTokenVerifier(publicJwkOf(JSON.stringify(signingKey().jwk)));
    expect(await verify("not a token")).toBeNull();
  });
});
