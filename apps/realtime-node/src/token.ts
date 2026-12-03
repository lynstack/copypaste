import {
  CLIP_EVENTS_TOPIC_CLAIM,
  CLIP_TOPIC_CLAIM,
  CLIP_WATCH_TOPIC_CLAIM,
  REALTIME_TOKEN_ISSUER,
} from "@copypaste/protocol/claims";
import type { PublicJwk } from "@copypaste/protocol/settings";
import { importJWK, jwtVerify } from "jose";
import type { Grant } from "./hub.ts";

/**
 * Checks live-sync tokens with `publicJwk` (REALTIME_PUBLIC_KEY), the public half of the key the
 * app's server signs them with (`signRealtimeToken`): ES256, issued by `REALTIME_TOKEN_ISSUER`,
 * unexpired, naming the events channel and, unless it admits that alone, the clip's channel or
 * one to watch.
 * Supabase's `role` and `aud` are ignored.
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
      const topic = payload[CLIP_TOPIC_CLAIM] ?? null;
      const eventsTopic = payload[CLIP_EVENTS_TOPIC_CLAIM];
      const watchTopic = payload[CLIP_WATCH_TOPIC_CLAIM] ?? null;
      const isTopic = (claim: unknown) => typeof claim === "string" && claim !== "";
      if (topic !== null && !isTopic(topic)) return null;
      if (watchTopic !== null && !isTopic(watchTopic)) return null;
      if (!isTopic(eventsTopic)) return null;
      if (payload.exp === undefined) return null;
      return {
        topics: {
          topic: topic as string | null,
          eventsTopic: eventsTopic as string,
          watchTopic: watchTopic as string | null,
        },
        expiresAt: payload.exp,
      };
    } catch {
      return null;
    }
  };
}
