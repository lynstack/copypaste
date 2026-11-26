import type * as Cipher from "@copypaste/crypto/cipher";

const keys = new Map<string, Promise<CryptoKey>>();

/**
 * `deriveKey` for a test: the same key for the same passphrase, salt and iterations, made at
 * once. PBKDF2's slow iterations are paid only by @copypaste/crypto's own test of them.
 */
export const fastDeriveKey: typeof Cipher.deriveKey = (passphrase, salt, iterations) => {
  const id = `${iterations}:${salt}:${passphrase}`;
  const key =
    keys.get(id) ??
    crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  keys.set(id, key);
  return key;
};
