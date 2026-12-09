import {
  ENCRYPTION_OVERHEAD_BYTES,
  MAX_STORED_TEXT_BYTES,
  sealedBase64Bytes,
  SITE_LIMIT_BOUNDS,
} from "@copypaste/core/limits";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import {
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
  newSalt,
} from "./passphrase-cipher.ts";

const aesKey = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const key = await aesKey();
const otherKey = await aesKey();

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
});

describe("byte encryption", () => {
  it("round-trips a large binary payload, its IV and tag the overhead the limits count", async () => {
    const data = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 31) % 256);
    const sealed = await encryptBytes(key, data);
    expect(sealed.length).toBe(data.length + ENCRYPTION_OVERHEAD_BYTES);
    expect(new Uint8Array(await decryptBytes(key, sealed))).toEqual(data);
  });
});

describe("associated data", () => {
  const aad = new TextEncoder().encode("whose: clip A");
  const data = new TextEncoder().encode("secret");

  it("opens only with the data it was sealed with", async () => {
    const sealed = await encryptBytes(key, data, aad);
    expect(new Uint8Array(await decryptBytes(key, sealed, aad))).toEqual(data);
    const elsewhere = new TextEncoder().encode("whose: clip B");
    await expect(decryptBytes(key, sealed, elsewhere)).rejects.toMatchObject({
      name: "OperationError",
    });
    await expect(decryptBytes(key, sealed)).rejects.toMatchObject({ name: "OperationError" });
  });

  it("never opens, given data, what was sealed without any", async () => {
    const sealed = await encryptBytes(key, data);
    await expect(decryptBytes(key, sealed, aad)).rejects.toMatchObject({ name: "OperationError" });
  });
});

describe("text bound to associated data", () => {
  const aad = new TextEncoder().encode("whose: clip A");

  it("opens only with the data it was sealed with", async () => {
    const sealed = await encryptText(key, "secret", aad);
    expect(await decryptText(key, sealed, aad)).toBe("secret");
    await expect(decryptText(key, sealed)).rejects.toMatchObject({ name: "OperationError" });
  });
});
