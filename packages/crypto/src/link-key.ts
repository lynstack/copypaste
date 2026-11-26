// A clip's key from a secret its link carries (`#name.k1<secret>`): never sent to the server,
// which stores only the salt and ciphertext, as for a passphrase.

import { LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import { fromBase64, fromBase64url, toBase64url } from "./base64.ts";

/** The secret's size: 128 bits, out of reach of a search even offline against the key check. */
export const LINK_SECRET_BYTES = 16;

// HKDF's `info`: binds the key to this use and version, so another derivation never meets it.
const INFO = new TextEncoder().encode("copypaste link key v1");

/** A new random secret, base64url (`LINK_SECRET_PATTERN`). */
export function newLinkSecret(): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(LINK_SECRET_BYTES)));
}

/**
 * The AES-GCM key `secret` (`LINK_SECRET_PATTERN`) opens under the clip's `salt` (base64), by
 * HKDF-SHA-256: fast, as a random secret needs no stretching. Not extractable. Throws when
 * `secret` isn't one.
 */
export async function importLinkKey(secret: string, salt: string): Promise<CryptoKey> {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  const material = await crypto.subtle.importKey("raw", fromBase64url(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: fromBase64(salt), info: INFO },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
