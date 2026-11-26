// Runs in the browser and on the server alike, so it uses btoa/atob rather than Buffer.

/** Bytes as standard base64, with padding. */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // Chunked: spreading a large array into one call overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Standard base64, padded or not, as bytes. Throws on characters outside the alphabet. */
export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Bytes as base64url without padding (RFC 4648 §5), as JWTs and JWKs use. */
export function toBase64url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url, padded or not, as bytes. */
export function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  return fromBase64(value.replace(/-/g, "+").replace(/_/g, "/"));
}
