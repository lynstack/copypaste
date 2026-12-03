// AES-GCM under a key made elsewhere (`clip-keys`): a clip's content key, a file's own key.

import { fromBase64, toBase64 } from "./base64.ts";

const IV_BYTES = 12;

/** A random 16-byte salt, base64. */
export function newSalt(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(16)));
}

const gcm = (iv: Uint8Array<ArrayBuffer>, aad: BufferSource | undefined): AesGcmParams =>
  aad ? { name: "AES-GCM", iv, additionalData: aad } : { name: "AES-GCM", iv };

/**
 * Output layout: IV (12 bytes) || ciphertext+tag. `aad`: data the ciphertext is bound to without
 * holding it (what it is and whose), which opening it must give again.
 */
export async function encryptBytes(
  key: CryptoKey,
  data: BufferSource,
  aad?: BufferSource,
): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = new Uint8Array(await crypto.subtle.encrypt(gcm(iv, aad), key, data));
  const out = new Uint8Array(IV_BYTES + ct.length);
  out.set(iv);
  out.set(ct, IV_BYTES);
  return out;
}

/** Throws if the key or the `aad` is wrong, or the data was tampered with. */
export async function decryptBytes(
  key: CryptoKey,
  data: Uint8Array<ArrayBuffer>,
  aad?: BufferSource,
): Promise<ArrayBuffer> {
  const iv = data.subarray(0, IV_BYTES);
  const ct = data.subarray(IV_BYTES);
  return crypto.subtle.decrypt(gcm(iv, aad), key, ct);
}

/** Base64 of the `encryptBytes` layout of `text`'s UTF-8, bound to `aad` as `encryptBytes` is. */
export async function encryptText(
  key: CryptoKey,
  text: string,
  aad?: BufferSource,
): Promise<string> {
  return toBase64(await encryptBytes(key, new TextEncoder().encode(text), aad));
}

/** Throws if the key or the `aad` is wrong, or the data was tampered with. */
export async function decryptText(
  key: CryptoKey,
  payload: string,
  aad?: BufferSource,
): Promise<string> {
  return new TextDecoder().decode(await decryptBytes(key, fromBase64(payload), aad));
}
