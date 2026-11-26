// The passphrase and key never leave the device; the server stores only the salt, the iteration
// count and ciphertext.

import { fromBase64, toBase64 } from "./base64.ts";

const IV_BYTES = 12;

/** A random 16-byte salt, base64. */
export function newSalt(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(16)));
}

/**
 * PBKDF2-SHA-256 to an AES-GCM key; deliberately slow, so derive once per clip. `iterations`:
 * `KDF_ITERATIONS` for a new key, the clip's `kdfIterations` to open one.
 */
export async function deriveKey(
  passphrase: string,
  salt: string,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: fromBase64(salt), iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Output layout: IV (12 bytes) || ciphertext+tag. */
export async function encryptBytes(
  key: CryptoKey,
  data: BufferSource,
): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
  const out = new Uint8Array(IV_BYTES + ct.length);
  out.set(iv);
  out.set(ct, IV_BYTES);
  return out;
}

/** Throws if the key is wrong or the data was tampered with. */
export async function decryptBytes(
  key: CryptoKey,
  data: Uint8Array<ArrayBuffer>,
): Promise<ArrayBuffer> {
  const iv = data.subarray(0, IV_BYTES);
  const ct = data.subarray(IV_BYTES);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
}

/** Base64 of the `encryptBytes` layout. */
export async function encryptText(key: CryptoKey, text: string): Promise<string> {
  return toBase64(await encryptBytes(key, new TextEncoder().encode(text)));
}

/** Throws if the key is wrong or the data was tampered with. */
export async function decryptText(key: CryptoKey, payload: string): Promise<string> {
  return new TextDecoder().decode(await decryptBytes(key, fromBase64(payload)));
}
