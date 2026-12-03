import { createPrivateKey, type JsonWebKeyInput, type KeyObject } from "node:crypto";
import { SignJWT } from "jose";
import {
  CLIP_EVENTS_TOPIC_CLAIM,
  CLIP_TOPIC_CLAIM,
  CLIP_WATCH_TOPIC_CLAIM,
  LIVE_SYNC_ROLE,
  REALTIME_TOKEN_ISSUER,
  type TokenTopics,
} from "../claims.ts";

// The live-sync token the app's server signs and Supabase's Realtime or our realtime server
// verifies: its claims are the contract of `claims.ts`.

/** The client refreshes its token before this runs out. */
export const REALTIME_TOKEN_TTL_SECONDS = 60 * 60;

/** The ES256 private key (a JWK with a `kid`) imported into Supabase as a JWT signing key. */
export type SigningKey = { jwk: JsonWebKeyInput["key"] & { kid: string }; key: KeyObject };

/**
 * Supabase trusts the JWT because the key is one of the project's signing keys; our realtime
 * server, because it verifies it with the key's public half. `now`: seconds. Each of `topic` and
 * `watchTopic` null leaves its claim out: both, a token for the events channel alone.
 */
export async function signRealtimeToken(
  { topic, eventsTopic, watchTopic }: TokenTopics,
  signingKey: SigningKey,
  now = Math.floor(Date.now() / 1000),
): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = now + REALTIME_TOKEN_TTL_SECONDS;
  // Supabase's Realtime runs the policies on realtime.messages as `role`; CopyPaste's realtime
  // server must accept or ignore it and the audience.
  const claims = {
    role: LIVE_SYNC_ROLE,
    ...(topic === null ? {} : { [CLIP_TOPIC_CLAIM]: topic }),
    [CLIP_EVENTS_TOPIC_CLAIM]: eventsTopic,
    ...(watchTopic === null ? {} : { [CLIP_WATCH_TOPIC_CLAIM]: watchTopic }),
  };
  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: signingKey.jwk.kid, typ: "JWT" })
    .setIssuer(REALTIME_TOKEN_ISSUER)
    .setSubject(topic ?? watchTopic ?? eventsTopic)
    .setAudience(LIVE_SYNC_ROLE)
    .setIssuedAt(now)
    .setExpirationTime(expiresAt)
    .sign(signingKey.key);
  return { token, expiresAt };
}

/** The signing key `jwk` names, ready to sign with. */
export function signingKeyFrom(jwk: SigningKey["jwk"]): SigningKey {
  return { jwk, key: createPrivateKey({ key: jwk, format: "jwk" }) };
}
