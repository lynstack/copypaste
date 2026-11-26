import {
  CLIP_EVENTS_TOPIC_CLAIM,
  CLIP_TOPIC_CLAIM,
  REALTIME_TOKEN_ISSUER,
} from "@copypaste/protocol/claims";
import type { PublicJwk } from "@copypaste/protocol/settings";
import { importJWK, jwtVerify } from "jose";
import type { Grant } from "./hub.ts";

/**
 * Checks live-sync tokens with `publicJwk` (REALTIME_PUBLIC_KEY), the public half of the key the
 * app's server signs them with (`signRealtimeToken`): ES256, issued by `REALTIME_TOKEN_ISSUER`,
 * unexpired, naming both channels. Supabase's `role` and `aud` are ignored.
 */
export async function createTokenVerifier(
  publicJwk: PublicJwk,
): Promise<(token: string) => Promise<Grant | null>> {
  const { kty, crv, x, y } = publicJwk;
  const key = await importJWK({ kty, crv, x, y }, "ES256");
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["ES256"],
        issuer: REALTIME_TOKEN_ISSUER,
      });
      const topic = payload[CLIP_TOPIC_CLAIM];
      const eventsTopic = payload[CLIP_EVENTS_TOPIC_CLAIM];
      if (typeof topic !== "string" || typeof eventsTopic !== "string") return null;
      if (topic === "" || eventsTopic === "" || payload.exp === undefined) return null;
      return { topics: { topic, eventsTopic }, expiresAt: payload.exp };
    } catch {
      return null;
    }
  };
}
