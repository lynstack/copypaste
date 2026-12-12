import { isBareOrigin, isRealtimeOrigin } from "@copypaste/core/origin";
import * as v from "valibot";

// The rules of the live-sync settings our realtime server and the app's server read, each
// message naming no setting: the config puts its name first.

const NOT_A_SIGNING_KEY = "must be a P-256 private JWK with a kid";

/**
 * The ES256 private JWK, with its `kid`, live-sync tokens are signed with: Supabase trusts it as
 * one of its signing keys, and our realtime server verifies with its public half.
 */
export const SigningJwk = v.pipe(
  v.string(),
  v.parseJson(undefined, NOT_A_SIGNING_KEY),
  v.looseObject(
    {
      kty: v.literal("EC", NOT_A_SIGNING_KEY),
      crv: v.literal("P-256", NOT_A_SIGNING_KEY),
      d: v.string(NOT_A_SIGNING_KEY),
      x: v.string(NOT_A_SIGNING_KEY),
      y: v.string(NOT_A_SIGNING_KEY),
      kid: v.string(NOT_A_SIGNING_KEY),
    },
    NOT_A_SIGNING_KEY,
  ),
);

const NOT_A_PUBLIC_KEY = 'must be a P-256 public JWK, without "d"';

/**
 * The public half of `SigningJwk`, all our realtime server needs to verify live-sync tokens:
 * a private key (with `d`) is refused, so the server never holds what signs them.
 */
export const PublicJwk = v.pipe(
  v.string(),
  v.parseJson(undefined, NOT_A_PUBLIC_KEY),
  v.looseObject(
    {
      kty: v.literal("EC", NOT_A_PUBLIC_KEY),
      crv: v.literal("P-256", NOT_A_PUBLIC_KEY),
      x: v.string(NOT_A_PUBLIC_KEY),
      y: v.string(NOT_A_PUBLIC_KEY),
    },
    NOT_A_PUBLIC_KEY,
  ),
  v.check((jwk) => !("d" in jwk), NOT_A_PUBLIC_KEY),
);

/** A public key as `PublicJwk` reads it. */
export type PublicJwk = v.InferOutput<typeof PublicJwk>;

/**
 * The public half of `signingKey`, a `SigningJwk` as text: the same key without `d`, as
 * `PublicJwk` reads it. Throws when `signingKey` isn't a signing key.
 */
export function publicJwkOf(signingKey: string): PublicJwk {
  const { kty, crv, x, y, kid } = v.parse(SigningJwk, signingKey);
  return v.parse(PublicJwk, JSON.stringify({ kty, crv, x, y, kid }));
}

/** A secret the operator makes: long enough that guessing it is hopeless. */
const secret = () => v.pipe(v.string(), v.minLength(32, "must be at least 32 characters"));

/** The Bearer token the app's server posts announcements to our realtime server with. */
export const ServerSecret = secret();

/** The key a clip's live-sync channel names are hashed with (`clipTopics`). */
export const TopicSecret = secret();

/** The Bearer token the cleanup's scheduler sends. */
export const CronSecret = secret();

/** Our realtime server's origin as browsers reach it: ws:// or wss://, with nothing more. */
export const RealtimeUrl = v.pipe(
  v.string(),
  v.check(isRealtimeOrigin, "must be a ws:// or wss:// origin, e.g. wss://realtime.example.com"),
);

/**
 * Our realtime server's origin as the app's server reaches it, when not the browsers' one: http://
 * or https://, with nothing more, e.g. a service's name inside a private network.
 */
export const RealtimeInternalUrl = v.pipe(
  v.string(),
  v.check(isBareOrigin, "must be an http:// or https:// origin, e.g. http://realtime:27101"),
);

/** At most this many STUN servers: a browser asks each, so more only slow a transfer's start. */
export const MAX_STUN_SERVERS = 4;
const STUN_URL = /^stuns?:[A-Za-z0-9.-]+(?::\d{1,5})?$/;
const NOT_STUN_URLS = `must be up to ${MAX_STUN_SERVERS} stun: or stuns: URLs, e.g. stun:stun.example.com:3478`;

/**
 * The STUN servers a direct transfer's browsers ask for their public address, from a list split by
 * commas or spaces: `stun:host[:port]` or `stuns:`. An empty list has none, and a transfer then
 * connects only two devices on one network.
 */
export const StunUrls = v.pipe(
  v.string(),
  v.transform((text) => text.split(/[\s,]/).filter((url) => url !== "")),
  v.maxLength(MAX_STUN_SERVERS, NOT_STUN_URLS),
  v.check((urls) => urls.every((url) => STUN_URL.test(url)), NOT_STUN_URLS),
);
