import { KDF_ITERATIONS } from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import { importLinkKey, newLinkSecret } from "@copypaste/crypto/link-key";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { createSealing } from "./sealing.ts";

// PBKDF2 at KDF_ITERATIONS is slow on purpose: a stand-in iterates once, recording the ask.
const deriveKey = vi.fn<typeof cipher.deriveKey>((passphrase, salt) =>
  cipher.deriveKey(passphrase, salt, 1),
);
const { newClipRequest, opensKeyCheck } = createSealing({ ...cipher, importLinkKey, deriveKey });

const PLAIN = { text: "hello", passphrase: null, burnAfterRead: false, ttlMinutes: undefined };

describe("newClipRequest", () => {
  it("makes a plain clip's create, only while the name is free, on the site's lifetime", async () => {
    expect(await newClipRequest(PLAIN)).toStrictEqual({
      body: {
        content: "hello",
        encrypted: false,
        salt: null,
        keyCheck: null,
        burnAfterRead: false,
        createOnly: true,
      },
      key: null,
      salt: null,
      lock: null,
    });
    expect(deriveKey).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty passphrase as none", { passphrase: "" }, { encrypted: false }],
    ["burn after read", { burnAfterRead: true }, { burnAfterRead: true }],
    ["a lifetime in minutes", { ttlMinutes: 60 }, { ttlMinutes: 60 }],
    ["kept while in use", { ttlMinutes: null }, { ttlMinutes: null }],
  ])("takes %s", async (_, inputs, sent) => {
    expect((await newClipRequest({ ...PLAIN, ...inputs })).body).toMatchObject(sent);
  });

  it("seals the text under a key from the passphrase and a new salt, with its key check", async () => {
    const { body, key, salt } = await newClipRequest({ ...PLAIN, passphrase: "secret words" });
    expect(deriveKey.mock.calls).toEqual([["secret words", salt, KDF_ITERATIONS]]);
    expect(body).toMatchObject({
      encrypted: true,
      salt,
      keyKind: "passphrase",
      kdfIterations: KDF_ITERATIONS,
    });
    const sealedUnder = defined(key ?? undefined, "the key");
    expect(await cipher.decryptText(sealedUnder, defined(body.content))).toBe("hello");
    expect(await opensKeyCheck(sealedUnder, defined(body.keyCheck ?? undefined))).toBe(true);
    const other = await newClipRequest({ ...PLAIN, passphrase: "secret words" });
    expect(other.salt).not.toBe(salt);
  });

  it("seals the text under a key from a link's secret and a new salt, named as a link's", async () => {
    const secret = newLinkSecret();
    const made = await newClipRequest({ ...PLAIN, passphrase: null, linkSecret: secret });
    const { body, key, salt } = made;
    expect(deriveKey).not.toHaveBeenCalled();
    expect(body).toMatchObject({ encrypted: true, salt, keyKind: "link" });
    expect(body).not.toHaveProperty("kdfIterations");
    expect(made.lock).toEqual({ kind: "link", salt });
    const opener = await importLinkKey(secret, defined(salt ?? undefined, "the salt"));
    expect(await cipher.decryptText(opener, defined(body.content))).toBe("hello");
    expect(
      await opensKeyCheck(defined(key ?? undefined), defined(body.keyCheck ?? undefined)),
    ).toBe(true);
    expect(JSON.stringify(body)).not.toContain(secret);
  });
});
