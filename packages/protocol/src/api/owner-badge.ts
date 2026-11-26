import * as v from "valibot";

/**
 * The server's signature that a presence key and device key belong to the clip's creator.
 * `exp` is in Unix seconds; `sig` is a base64url raw (r||s) ES256 signature.
 */
export const OwnerBadge = v.object({ exp: v.number(), sig: v.string() });
export type OwnerBadge = v.InferOutput<typeof OwnerBadge>;

/** An ECDSA P-256 coordinate: 32 bytes, base64url. */
const COORDINATE_RE = /^[A-Za-z0-9_-]{43}$/;
const NOT_A_DEVICE_KEY = "deviceKey must be a P-256 public key ({ x, y })";
const coordinate = v.pipe(v.string(NOT_A_DEVICE_KEY), v.regex(COORDINATE_RE, NOT_A_DEVICE_KEY));

/** A device's ECDSA P-256 public key: the `x` and `y` of its JWK, base64url. */
export const DeviceKey = v.object({ x: coordinate, y: coordinate }, NOT_A_DEVICE_KEY);
export type DeviceKey = v.InferOutput<typeof DeviceKey>;

// Each signed text starts with its own label and contains newlines, so it is never a JWS signing
// input, and no signature can pass for another kind or for a token signed by the same key.

/** The text an owner badge signs. */
export function ownerBadgeMessage(
  topic: string,
  presenceKey: string,
  deviceKey: DeviceKey,
  exp: number,
): string {
  return `copypaste-owner-badge\n${topic}\n${presenceKey}\n${deviceKey.x}.${deviceKey.y}\n${exp}`;
}

/**
 * The text a device signs with its own key to answer another device's challenge. `presenceRef`
 * is the server's id for one tracked presence, so a proof covers that presence and no other.
 */
export function ownerProofMessage(
  topic: string,
  presenceKey: string,
  presenceRef: string,
  nonce: string,
): string {
  return `copypaste-owner-proof\n${topic}\n${presenceKey}\n${presenceRef}\n${nonce}`;
}
