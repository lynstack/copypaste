import { createHash, timingSafeEqual } from "node:crypto";

/** The SHA-256 of a bearer secret in hex: the only form of it a clip stores. */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/**
 * Whether `secret` hashes to `storedHash` (`hashSecret`'s hex), compared in constant time; false,
 * without failing, for a stored hash of another length.
 */
export function matchesSecretHash(secret: string, storedHash: string): boolean {
  const sent = Buffer.from(hashSecret(secret), "hex");
  const stored = Buffer.from(storedHash, "hex");
  return sent.length === stored.length && timingSafeEqual(sent, stored);
}
