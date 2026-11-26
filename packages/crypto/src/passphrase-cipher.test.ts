import {
  MAX_STORED_TEXT_BYTES,
  sealedBase64Bytes,
  sealedFileBytes,
  SITE_LIMIT_BOUNDS,
} from "@copypaste/core/limits";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import {
  decryptBytes,
  decryptText,
  deriveKey,
  encryptBytes,
  encryptText,
  newSalt,
} from "./passphrase-cipher.ts";

// PBKDF2 is slow by design: these tests derive with few iterations, as none is about their count.
const ITERATIONS = 1_000;
const salt = newSalt();
const key = await deriveKey("correct horse battery staple", salt, ITERATIONS);
const otherKey = await deriveKey("wrong passphrase", salt, ITERATIONS);

describe("newSalt", () => {
  it("returns 16 random bytes as base64", () => {
    const a = newSalt();
    expect(atob(a)).toHaveLength(16);
    expect(a).not.toBe(newSalt());
  });
});

describe("text encryption", () => {
  it("round-trips unicode text", async () => {
    const text = "Xin chào 👋 — line\nbreak";
    expect(await decryptText(key, await encryptText(key, text))).toBe(text);
  });

  it("round-trips text longer than the 32 KB base64 chunk size", async () => {
    const text = "0123456789abcdef".repeat(5000); // 80 KB
    expect(await decryptText(key, await encryptText(key, text))).toBe(text);
  });

  it("encrypts a text to the size the server counts it sealed", async () => {
    for (const bytes of [0, 1, 2, 3, 1000]) {
      const sealed = await encryptText(key, "x".repeat(bytes));
      expect(sealed).toHaveLength(sealedBase64Bytes(bytes));
    }
  });

  it("encrypts any site's largest text to the size the server and database take", async () => {
    const largest = await encryptText(key, "x".repeat(SITE_LIMIT_BOUNDS.maxTextBytes.max));
    expect(largest).toHaveLength(MAX_STORED_TEXT_BYTES);
  });

  it("uses a fresh IV, so the same text encrypts differently", async () => {
    expect(await encryptText(key, "same")).not.toBe(await encryptText(key, "same"));
  });

  it("fails with the wrong key", async () => {
    const payload = await encryptText(key, "secret");
    await expect(decryptText(otherKey, payload)).rejects.toMatchObject({ name: "OperationError" });
  });

  it("fails when the ciphertext is tampered with", async () => {
    const bytes = Uint8Array.from(atob(await encryptText(key, "secret")), (c) => c.charCodeAt(0));
    bytes[bytes.length - 1] = defined(bytes.at(-1)) ^ 1;
    const tampered = btoa(String.fromCharCode(...bytes));
    await expect(decryptText(key, tampered)).rejects.toMatchObject({ name: "OperationError" });
  });

  it("derives the same key from the same passphrase and salt", async () => {
    const again = await deriveKey("correct horse battery staple", salt, ITERATIONS);
    expect(await decryptText(again, await encryptText(key, "hi"))).toBe("hi");
  });

  // Kept in IndexedDB (`@copypaste/react`'s key-store.ts): its bytes must never be read there.
  it("derives a key whose bytes can't be exported", async () => {
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toMatchObject({
      name: "InvalidAccessError",
    });
  });

  it("derives a different key with a different iteration count", async () => {
    const other = await deriveKey("correct horse battery staple", salt, ITERATIONS / 2);
    await expect(decryptText(other, await encryptText(key, "hi"))).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});

describe("byte encryption", () => {
  it("round-trips a large binary payload, sealed as large as the limits allow for", async () => {
    const data = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 31) % 256);
    const sealed = await encryptBytes(key, data);
    expect(sealed.length).toBe(sealedFileBytes(data.length));
    expect(new Uint8Array(await decryptBytes(key, sealed))).toEqual(data);
  });
});
