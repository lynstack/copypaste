import { sign } from "node:crypto";
import { ownerBadgeMessage, type DeviceKey, type OwnerBadge } from "@copypaste/protocol/api";
import { REALTIME_TOKEN_TTL_SECONDS, type SigningKey } from "@copypaste/protocol/server";

/**
 * Signs that `presenceKey` with `deviceKey` on `topic` is the creator's device; only the holder of
 * the device's private key can then prove it. `now`: seconds.
 */
export function signOwnerBadge(
  topic: string,
  presenceKey: string,
  deviceKey: DeviceKey,
  signingKey: SigningKey,
  now = Math.floor(Date.now() / 1000),
): OwnerBadge {
  const exp = now + REALTIME_TOKEN_TTL_SECONDS;
  const signature = sign(
    "sha256",
    Buffer.from(ownerBadgeMessage(topic, presenceKey, deviceKey, exp)),
    {
      key: signingKey.key,
      dsaEncoding: "ieee-p1363",
    },
  );
  return { exp, sig: signature.toString("base64url") };
}

/** The public half of the signing key, which browsers use to check owner badges. */
export function publicSigningKey(signingKey: SigningKey): JsonWebKey {
  const { kty, crv, x, y } = signingKey.jwk;
  return { kty, crv, x, y };
}
