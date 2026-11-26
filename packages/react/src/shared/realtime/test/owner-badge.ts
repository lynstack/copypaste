import { generateKeyPairSync, sign } from "node:crypto";
import { defined } from "@copypaste/vitest-config";
import { ownerBadgeMessage, type DeviceKey } from "#/shared/api";

/** The topic the tests' badges are signed for. */
export const TOPIC = "clip-abc";

const server = generateKeyPairSync("ec", { namedCurve: "P-256" });

const { kty, crv, x, y } = server.publicKey.export({ format: "jwk" });

/** The public half of the key the tests' server signs owner badges with, as a grant names it. */
export const serverJwk = { kty: defined(kty), crv: defined(crv), x: defined(x), y: defined(y) };

/** An owner badge for `key` holding `deviceKey` on `TOPIC`, signed as the server signs one. */
export function badge(key: string, deviceKey: DeviceKey) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const sig = sign("sha256", Buffer.from(ownerBadgeMessage(TOPIC, key, deviceKey, exp)), {
    key: server.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return { exp, sig: sig.toString("base64url") };
}
