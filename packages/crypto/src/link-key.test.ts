import { hkdfSync } from "node:crypto";
import { LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import { describe, expect, it } from "vitest";
import { fromBase64, fromBase64url } from "./base64.ts";
import { importLinkKey, LINK_SECRET_BYTES, newLinkSecret } from "./link-key.ts";
import { decryptText, encryptText, newSalt } from "./passphrase-cipher.ts";

const salt = newSalt();
const secret = newLinkSecret();

/** The key the format names, made by Node's own HKDF: what any reader of a link must derive. */
async function referenceKey(linkSecret: string, clipSalt: string) {
  const bytes = hkdfSync(
    "sha256",
    fromBase64url(linkSecret),
    fromBase64(clipSalt),
    "copypaste link key v1",
    32,
  );
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

describe("newLinkSecret", () => {
  it("returns 16 random bytes as unpadded base64url", () => {
    expect(secret).toMatch(LINK_SECRET_PATTERN);
    expect(fromBase64url(secret)).toHaveLength(LINK_SECRET_BYTES);
    expect(secret).not.toBe(newLinkSecret());
  });
});

describe("importLinkKey", () => {
  it("derives the key HKDF-SHA-256 makes from the secret, the clip's salt and the format's info", async () => {
    const sealed = await encryptText(await referenceKey(secret, salt), "hello");
    expect(await decryptText(await importLinkKey(secret, salt), sealed)).toBe("hello");
  });

  it("derives another key under another salt, or from another secret", async () => {
    const sealed = await encryptText(await importLinkKey(secret, salt), "hello");
    await expect(decryptText(await importLinkKey(secret, newSalt()), sealed)).rejects.toThrow(
      DOMException,
    );
    await expect(decryptText(await importLinkKey(newLinkSecret(), salt), sealed)).rejects.toThrow(
      DOMException,
    );
  });

  it("makes a key the page can use but never read", async () => {
    const key = await importLinkKey(secret, salt);
    expect(key.extractable).toBe(false);
    expect(key.usages.toSorted()).toEqual(["decrypt", "encrypt"]);
  });

  it.each([
    ["a cut-off secret", secret.slice(0, 21)],
    ["a longer one", `${secret}A`],
    ["one outside base64url", `${secret.slice(0, 21)}+`],
    ["an empty one", ""],
  ])("refuses %s", async (_, bad) => {
    await expect(importLinkKey(bad, salt)).rejects.toThrow("Not a link secret");
  });
});
