import { createCipheriv, createDecipheriv, hkdfSync, pbkdf2Sync } from "node:crypto";
import { SEALED_LINK_SECRET_LENGTH, WRAPPED_KEY_LENGTH } from "@copypaste/core/limits";
import { describe, expect, it } from "vitest";
import { fromBase64, fromBase64url, toBase64 } from "./base64.ts";
import {
  associatedData,
  contentItemData,
  type ContentItem,
  contentKey,
  contentKeyBits,
  FILE_KEY_BYTES,
  fileCipherKey,
  fileChunkData,
  fileMetaData,
  linkAuthToken,
  linkSecretsKey,
  linkSlotKeys,
  newFileKey,
  newKeyId,
  newRootSecret,
  openLinkSecret,
  passphraseSlotKeys,
  readSlotKeys,
  ROOT_SECRET_BYTES,
  sealLinkSecret,
  type SlotLabel,
  unwrapContentKey,
  unwrapFileKey,
  unwrapRootSecret,
  wrapContentKey,
  wrapFileKey,
  wrapRootSecret,
  writeProof,
} from "./clip-keys.ts";
import { newLinkSecret } from "./link-key.ts";
import { decryptText, encryptText, newSalt } from "./passphrase-cipher.ts";

// PBKDF2 is slow by design: these tests derive with few iterations, as none is about their count.
const ITERATIONS = 1_000;
const IV_BYTES = 12;
const TAG_BYTES = 16;

// The format, made by Node's own HKDF, PBKDF2 and AES-GCM: what any reader of a clip must do.
const reference = {
  hkdf: (secret: Uint8Array, salt: Uint8Array, info: string) =>
    Buffer.from(hkdfSync("sha256", secret, salt, info, 32)),
  pbkdf2: (passphrase: string, salt: string) =>
    pbkdf2Sync(passphrase, fromBase64(salt), ITERATIONS, 32, "sha256"),
  aad: (label: string, ids: string[]) => Buffer.from(JSON.stringify([label, ...ids])),
  open(key: Uint8Array, sealed: string, aad?: Uint8Array) {
    const bytes = fromBase64(sealed);
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, IV_BYTES));
    if (aad) decipher.setAAD(aad);
    decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
    return Buffer.concat([decipher.update(bytes.subarray(IV_BYTES, -TAG_BYTES)), decipher.final()]);
  },
  seal(key: Uint8Array, text: string) {
    const iv = Buffer.alloc(IV_BYTES, 7);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ct = Buffer.concat([cipher.update(text), cipher.final()]);
    return toBase64(Buffer.concat([iv, ct, cipher.getAuthTag()]));
  },
};

const root = Uint8Array.from({ length: ROOT_SECRET_BYTES }, (_, i) => i);
const keyId = newKeyId();
const slug = "notes";
const label: SlotLabel = { slug, keyId, slotId: "slot-1", kind: "passphrase" };

describe("new secrets", () => {
  it("makes a root secret, a key id and a file key of random bytes", () => {
    expect(newRootSecret()).toHaveLength(ROOT_SECRET_BYTES);
    expect(newRootSecret()).not.toEqual(newRootSecret());
    expect(fromBase64(newKeyId())).toHaveLength(16);
    expect(newKeyId()).not.toBe(newKeyId());
    expect(newFileKey()).toHaveLength(FILE_KEY_BYTES);
    expect(newFileKey()).not.toEqual(newFileKey());
  });
});

describe("associatedData", () => {
  it("is the JSON array of the label and the ids, so two lists never give the same bytes", () => {
    expect(new TextDecoder().decode(associatedData("label v1", ["a", "b"]))).toBe(
      '["label v1","a","b"]',
    );
    expect(associatedData("l", ["a,b"])).not.toEqual(associatedData("l", ["a", "b"]));
    expect(associatedData("l", ['a","b'])).not.toEqual(associatedData("l", ["a", "b"]));
  });
});

describe("contentKey", () => {
  it("is HKDF-SHA-256 of the root secret with no salt and the content info", async () => {
    const key = reference.hkdf(root, new Uint8Array(), "copypaste content v1");
    expect(await decryptText(await contentKey(root), reference.seal(key, "hello"))).toBe("hello");
  });

  it("is another key under another root secret", async () => {
    const sealed = await encryptText(await contentKey(root), "hello");
    await expect(decryptText(await contentKey(newRootSecret()), sealed)).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  it("can seal and open but never be read", async () => {
    const key = await contentKey(root);
    expect(key.extractable).toBe(false);
    expect(key.usages.toSorted()).toEqual(["decrypt", "encrypt"]);
  });
});

describe("writeProof", () => {
  it("is HKDF-SHA-256 of the root secret with the write info, as base64url", async () => {
    const proof = reference.hkdf(root, new Uint8Array(), "copypaste write v1");
    expect(fromBase64url(await writeProof(root))).toEqual(new Uint8Array(proof));
  });

  it("is not the content key's bytes", async () => {
    const proof = fromBase64url(await writeProof(root));
    const content = reference.hkdf(root, new Uint8Array(), "copypaste content v1");
    expect(proof).not.toEqual(new Uint8Array(content));
  });
});

const salt = newSalt();
const keys = await passphraseSlotKeys("correct horse", salt, ITERATIONS);

describe("passphrase slots", () => {
  it("wraps the root secret under PBKDF2-SHA-256, bound to the clip, key, slot and kind", async () => {
    const wrapped = await wrapRootSecret(keys.wrap, root, label);
    const aad = reference.aad("copypaste slot v1", [slug, keyId, "slot-1", "passphrase"]);
    const opened = reference.open(reference.pbkdf2("correct horse", salt), wrapped, aad);
    expect(new Uint8Array(opened)).toEqual(root);
    expect(await unwrapRootSecret(keys.unwrap, wrapped, label)).toEqual(root);
  });

  it("opens with the same passphrase and salt, derived again", async () => {
    const wrapped = await wrapRootSecret(keys.wrap, root, label);
    const again = await passphraseSlotKeys("correct horse", salt, ITERATIONS);
    expect(await unwrapRootSecret(again.unwrap, wrapped, label)).toEqual(root);
  });

  it.each([
    ["another passphrase", () => passphraseSlotKeys("wrong horse", salt, ITERATIONS)],
    ["another salt", () => passphraseSlotKeys("correct horse", newSalt(), ITERATIONS)],
    ["another count", () => passphraseSlotKeys("correct horse", salt, ITERATIONS / 2)],
  ])("never opens under %s", async (_, other) => {
    const wrapped = await wrapRootSecret(keys.wrap, root, label);
    await expect(unwrapRootSecret((await other()).unwrap, wrapped, label)).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});

describe("link slots", () => {
  const secret = newLinkSecret();

  it("wraps the root secret under HKDF-SHA-256 of the link's secret and the slot's salt", async () => {
    const linkLabel: SlotLabel = { slug, keyId, slotId: "slot-2", kind: "link" };
    const keys = await linkSlotKeys(secret, salt);
    const wrapped = await wrapRootSecret(keys.wrap, root, linkLabel);
    const kek = reference.hkdf(fromBase64url(secret), fromBase64(salt), "copypaste link slot v1");
    const aad = reference.aad("copypaste slot v1", [slug, keyId, "slot-2", "link"]);
    expect(new Uint8Array(reference.open(kek, wrapped, aad))).toEqual(root);
    expect(await unwrapRootSecret(keys.unwrap, wrapped, linkLabel)).toEqual(root);
  });

  it.each([
    ["a cut-off secret", secret.slice(0, 21)],
    ["one outside base64url", `${secret.slice(0, 21)}+`],
    ["an empty one", ""],
  ])("refuses %s", async (_, bad) => {
    await expect(linkSlotKeys(bad, salt)).rejects.toThrow("Not a link secret");
  });
});

describe("linkAuthToken", () => {
  const secret = newLinkSecret();

  it("is HKDF-SHA-256 of the link's secret with the auth info, as base64url", async () => {
    const token = reference.hkdf(fromBase64url(secret), new Uint8Array(), "copypaste link auth v1");
    expect(fromBase64url(await linkAuthToken(secret))).toEqual(new Uint8Array(token));
  });

  it.each([
    ["a cut-off secret", secret.slice(0, 21)],
    ["one outside base64url", `${secret.slice(0, 21)}+`],
    ["an empty one", ""],
  ])("refuses %s", async (_, bad) => {
    await expect(linkAuthToken(bad)).rejects.toThrow("Not a link secret");
  });
});

describe("slot keys", () => {
  it("are two unreadable keys, one that only wraps and one that only unwraps", async () => {
    expect(keys.wrap.extractable).toBe(false);
    expect(keys.unwrap.extractable).toBe(false);
    expect(keys.wrap.usages).toEqual(["encrypt"]);
    expect(keys.unwrap.usages).toEqual(["decrypt"]);
    await expect(wrapRootSecret(keys.unwrap, root, label)).rejects.toMatchObject({
      name: "InvalidAccessError",
    });
  });

  it.each([
    ["another clip", { ...label, slug: "notes-2" }],
    ["another clip key", { ...label, keyId: newKeyId() }],
    ["another slot", { ...label, slotId: "slot-9" }],
    ["another kind", { ...label, kind: "link" as const }],
  ])("never opens a root secret wrapped for %s", async (_, other) => {
    const wrapped = await wrapRootSecret(keys.wrap, root, label);
    await expect(unwrapRootSecret(keys.unwrap, wrapped, other)).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});

describe("file keys", () => {
  it("wraps a file key by the content key, bound to the clip key", async () => {
    const content = await contentKey(root);
    const fileKey = newFileKey();
    const wrapped = await wrapFileKey(content, fileKey, keyId);
    const key = reference.hkdf(root, new Uint8Array(), "copypaste content v1");
    const aad = reference.aad("copypaste file key v1", [keyId]);
    expect(new Uint8Array(reference.open(key, wrapped, aad))).toEqual(fileKey);
    expect(await unwrapFileKey(content, wrapped, keyId)).toEqual(fileKey);
  });

  it("wraps again under a new content key, so a file is never sent again", async () => {
    const fileKey = newFileKey();
    const wrapped = await wrapFileKey(await contentKey(root), fileKey, keyId);
    const nextKeyId = newKeyId();
    const next = await contentKey(newRootSecret());
    const unwrapped = await unwrapFileKey(await contentKey(root), wrapped, keyId);
    const rewrapped = await wrapFileKey(next, unwrapped, nextKeyId);
    expect(await unwrapFileKey(next, rewrapped, nextKeyId)).toEqual(fileKey);
  });

  it("never opens a file key wrapped under another clip key", async () => {
    const content = await contentKey(root);
    const wrapped = await wrapFileKey(content, newFileKey(), keyId);
    await expect(unwrapFileKey(content, wrapped, newKeyId())).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  it("makes the file's cipher key from its bytes, which can't be read back", async () => {
    const fileKey = newFileKey();
    const key = await fileCipherKey(fileKey);
    expect(key.extractable).toBe(false);
    expect(key.usages.toSorted()).toEqual(["decrypt", "encrypt"]);
    expect(await decryptText(key, reference.seal(fileKey, "file bytes"))).toBe("file bytes");
  });
});

describe("link secrets", () => {
  const secret = newLinkSecret();
  const secretLabel = { keyId, slotId: "slot-2" };

  it("seals a link's secret by the links' secrets key, bound to the clip key and its slot", async () => {
    const secrets = await linkSecretsKey(root);
    const sealed = await sealLinkSecret(secrets, secret, secretLabel);
    const key = reference.hkdf(root, new Uint8Array(), "copypaste link secrets v1");
    const aad = reference.aad("copypaste link secret v1", [keyId, "slot", "slot-2"]);
    expect(reference.open(key, sealed, aad).toString()).toBe(secret);
    expect(await openLinkSecret(secrets, sealed, secretLabel)).toBe(secret);
  });

  // A read-only link's holder gets the content key: it must open no slot's secret, which opens the
  // root secret.
  it("never opens under the content key", async () => {
    const sealed = await sealLinkSecret(await linkSecretsKey(root), secret, secretLabel);
    await expect(openLinkSecret(await contentKey(root), sealed, secretLabel)).rejects.toMatchObject(
      {
        name: "OperationError",
      },
    );
  });

  it("seals a read-only or write-only link's secret bound to the clip key and that link", async () => {
    const secrets = await linkSecretsKey(root);
    const linkLabel = { keyId, linkId: "link-2", kind: "read" as const };
    const sealed = await sealLinkSecret(secrets, secret, linkLabel);
    const key = reference.hkdf(root, new Uint8Array(), "copypaste link secrets v1");
    const aad = reference.aad("copypaste link secret v1", [keyId, "link", "link-2", "read"]);
    expect(reference.open(key, sealed, aad).toString()).toBe(secret);
    expect(await openLinkSecret(secrets, sealed, linkLabel)).toBe(secret);
  });

  it.each([
    ["another clip key", { keyId: newKeyId(), slotId: "slot-2" }],
    ["another slot", { keyId, slotId: "slot-3" }],
    ["a link of the slot's id", { keyId, linkId: "slot-2", kind: "read" as const }],
  ])("never opens a secret sealed for %s", async (_, other) => {
    const secrets = await linkSecretsKey(root);
    const sealed = await sealLinkSecret(secrets, secret, secretLabel);
    await expect(openLinkSecret(secrets, sealed, other)).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});

describe("a link's secret, bound to its kind", () => {
  it("never opens a read-only link's secret as a write-only link's of its id", async () => {
    const secrets = await linkSecretsKey(root);
    const secret = newLinkSecret();
    const sealed = await sealLinkSecret(secrets, secret, { keyId, linkId: "l1", kind: "read" });
    await expect(
      openLinkSecret(secrets, sealed, { keyId, linkId: "l1", kind: "write" }),
    ).rejects.toMatchObject({ name: "OperationError" });
  });
});

describe("content items", () => {
  const LABELS: Record<ContentItem, string> = {
    text: "copypaste text v1",
    doc: "copypaste doc v1",
    snapshot: "copypaste snapshot v1",
    cursor: "copypaste cursor v1",
    draft: "copypaste draft v1",
  };
  const items = Object.keys(LABELS) as ContentItem[];

  it.each(items)("seals %s bound to its label and the clip key", async (item) => {
    const content = await contentKey(root);
    const sealed = await encryptText(content, "hello", contentItemData(item, keyId));
    const key = reference.hkdf(root, new Uint8Array(), "copypaste content v1");
    const aad = reference.aad(LABELS[item], [keyId]);
    expect(reference.open(key, sealed, aad).toString()).toBe("hello");
  });

  it.each(items)("never opens %s as another item, nor under another clip key", async (item) => {
    const content = await contentKey(root);
    const sealed = await encryptText(content, "hello", contentItemData(item, keyId));
    const elsewhere = [
      ...items.filter((other) => other !== item).map((other) => contentItemData(other, keyId)),
      contentItemData(item, newKeyId()),
    ];
    for (const aad of elsewhere) {
      await expect(decryptText(content, sealed, aad)).rejects.toMatchObject({
        name: "OperationError",
      });
    }
  });
});

describe("file items", () => {
  it("seals a file's name and type bound to their label alone", async () => {
    const fileKey = newFileKey();
    const sealed = await encryptText(await fileCipherKey(fileKey), "file", fileMetaData());
    const aad = reference.aad("copypaste file meta v1", []);
    expect(reference.open(fileKey, sealed, aad).toString()).toBe("file");
  });

  it.each([
    ["the first of several", 0, false, ["0", "more"]],
    ["a later one", 12, false, ["12", "more"]],
    ["the last", 12, true, ["12", "last"]],
    ["a file's only one", 0, true, ["0", "last"]],
  ])(
    "seals a chunk of a file's bytes bound to their label, its place and whether it is the last: %s",
    async (_, index, last, ids) => {
      const fileKey = newFileKey();
      const key = await fileCipherKey(fileKey);
      const sealed = await encryptText(key, "chunk", fileChunkData(index, last));
      const aad = reference.aad("copypaste file bytes v1", ids);
      expect(reference.open(fileKey, sealed, aad).toString()).toBe("chunk");
    },
  );

  it("never opens a file's name as its bytes", async () => {
    const key = await fileCipherKey(newFileKey());
    const sealed = await encryptText(key, "name", fileMetaData());
    await expect(decryptText(key, sealed, fileChunkData(0, true))).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});

// The database holds each stored wrap to its length: a test there reads the same constants.
describe("read slots", () => {
  const secret = newLinkSecret();

  it("wraps the content key's bytes under HKDF-SHA-256 of the link's secret, bound to the clip key", async () => {
    const bits = await contentKeyBits(root);
    expect(bits).toEqual(
      new Uint8Array(reference.hkdf(root, new Uint8Array(), "copypaste content v1")),
    );
    const wrapped = await wrapContentKey((await readSlotKeys(secret)).wrap, bits, keyId);
    const slotKey = reference.hkdf(
      fromBase64url(secret),
      new Uint8Array(),
      "copypaste read slot v1",
    );
    const aad = reference.aad("copypaste content key v1", [keyId]);
    expect(new Uint8Array(reference.open(slotKey, wrapped, aad))).toEqual(bits);
    // What it opens is the clip's content key: it reads what that key sealed.
    const opened = await unwrapContentKey((await readSlotKeys(secret)).unwrap, wrapped, keyId);
    expect(opened.extractable).toBe(false);
    expect(await decryptText(opened, await encryptText(await contentKey(root), "hello"))).toBe(
      "hello",
    );
  });

  it("makes another key than the link's token, from the same secret", async () => {
    const slotKey = reference.hkdf(
      fromBase64url(secret),
      new Uint8Array(),
      "copypaste read slot v1",
    );
    expect(fromBase64url(await linkAuthToken(secret))).not.toEqual(new Uint8Array(slotKey));
  });

  it.each([
    ["another link's secret", async () => (await readSlotKeys(newLinkSecret())).unwrap, keyId],
    ["another clip key", async () => (await readSlotKeys(secret)).unwrap, newKeyId()],
  ])("never opens a slot with %s", async (_, unwrapOf, otherKeyId) => {
    const wrapped = await wrapContentKey(
      (await readSlotKeys(secret)).wrap,
      await contentKeyBits(root),
      keyId,
    );
    await expect(unwrapContentKey(await unwrapOf(), wrapped, otherKeyId)).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  it("refuses what isn't a link secret", async () => {
    await expect(readSlotKeys(secret.slice(0, 21))).rejects.toThrow("Not a link secret");
  });
});

describe("the stored lengths", () => {
  it("are the database's for a wrapped root secret, a wrapped file key and a sealed link secret", async () => {
    const content = await contentKey(root);
    expect(await wrapRootSecret(keys.wrap, root, label)).toHaveLength(WRAPPED_KEY_LENGTH);
    expect(await wrapFileKey(content, newFileKey(), keyId)).toHaveLength(WRAPPED_KEY_LENGTH);
    const sealed = await sealLinkSecret(content, newLinkSecret(), { keyId, slotId: "slot-2" });
    expect(sealed).toHaveLength(SEALED_LINK_SECRET_LENGTH);
    const ofLink = await sealLinkSecret(content, newLinkSecret(), {
      keyId,
      linkId: "link-2",
      kind: "write",
    });
    expect(ofLink).toHaveLength(SEALED_LINK_SECRET_LENGTH);
    const slot = await readSlotKeys(newLinkSecret());
    const bits = await contentKeyBits(root);
    expect(await wrapContentKey(slot.wrap, bits, keyId)).toHaveLength(WRAPPED_KEY_LENGTH);
  });
});
