import { generateKeyPairSync } from "node:crypto";

/** A fresh ES256 private key as a JWK with a `kid`, as REALTIME_SIGNING_KEY holds one. */
export function testKey() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { ...privateKey.export({ format: "jwk" }), kid: "test-kid" };
}
