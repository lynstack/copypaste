import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { ownerBadgeMessage } from "@copypaste/protocol/api";
import { REALTIME_TOKEN_TTL_SECONDS, type SigningKey } from "@copypaste/protocol/server";
import { describe, expect, it } from "vitest";
import { publicSigningKey, signOwnerBadge } from "./owner-badge.ts";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const signingKey: SigningKey = {
  jwk: { ...privateKey.export({ format: "jwk" }), kid: "k" },
  key: privateKey,
};
const now = 1_800_000_000;
const deviceKey = { x: "device-x", y: "device-y" };

describe("signOwnerBadge", () => {
  const badge = signOwnerBadge("clip-abc", "device-1", deviceKey, signingKey, now);
  const publicKey = createPublicKey({ key: publicSigningKey(signingKey), format: "jwk" });
  const check = (topic: string, key: string, exp: number, device = deviceKey) =>
    verify(
      "sha256",
      Buffer.from(ownerBadgeMessage(topic, key, device, exp)),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(badge.sig, "base64url"),
    );

  it("expires with the Realtime token", () => {
    expect(badge.exp).toBe(now + REALTIME_TOKEN_TTL_SECONDS);
  });

  it("verifies only for its own channel, presence key, device key and expiry", () => {
    expect(check("clip-abc", "device-1", badge.exp)).toBe(true);
    expect(check("clip-other", "device-1", badge.exp)).toBe(false);
    expect(check("clip-abc", "device-2", badge.exp)).toBe(false);
    expect(check("clip-abc", "device-1", badge.exp + 1)).toBe(false);
    expect(check("clip-abc", "device-1", badge.exp, { x: "other-x", y: "device-y" })).toBe(false);
  });
});

describe("publicSigningKey", () => {
  it("never includes the private part", () => {
    expect(publicSigningKey(signingKey)).not.toHaveProperty("d");
    expect(publicSigningKey(signingKey)).not.toHaveProperty("kid");
  });
});
