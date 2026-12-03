import { createDecipheriv, createECDH, createHmac, hkdfSync } from "node:crypto";
import {
  ENTRY_KEY_MAC_LENGTH,
  ENTRY_PUBLIC_KEY_LENGTH,
  MAX_ENTRY_BYTES,
  MAX_STORED_ENTRY_BYTES,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import { describe, expect, it, vi } from "vitest";
import { fromBase64, fromBase64url, toBase64 } from "./base64.ts";
import { contentKey, newKeyId, newRootSecret } from "./clip-keys.ts";
import {
  entryKeyMac,
  isEntryKeyOfLink,
  newEntryKeyPair,
  openEntry,
  sealEntry,
  unwrapEntryPrivateKey,
  wrapEntryPrivateKey,
} from "./entry-keys.ts";
import { newLinkSecret } from "./link-key.ts";

const POINT_BYTES = 65;
const IV_BYTES = 12;
const TAG_BYTES = 16;

const keyId = newKeyId();
/** The secret of the write-only link the entries here are sent by. */
const secret = newLinkSecret();

/** A clip's entry keys as its devices hold them: the public key, and the private key unwrapped. */
async function clipEntryKeys(id = keyId) {
  const content = await contentKey(newRootSecret());
  const pair = await newEntryKeyPair();
  const wrapped = await wrapEntryPrivateKey(content, pair, id);
  const privateKey = await unwrapEntryPrivateKey(content, wrapped, id, pair.publicKey);
  return { ...pair, content, wrapped, opens: privateKey };
}

// The format, opened by Node's own ECDH, HKDF and AES-GCM: what any reader of an entry must do.
function referenceOpen(
  scalar: Uint8Array,
  publicKey: string,
  sealed: string,
  id: string,
  linkSecret: string,
) {
  const bytes = fromBase64(sealed);
  const oneTime = bytes.subarray(0, POINT_BYTES);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(scalar);
  const shared = ecdh.computeSecret(oneTime);
  const sender = Buffer.from(
    hkdfSync(
      "sha256",
      fromBase64url(linkSecret),
      new Uint8Array(),
      "copypaste entry sender v1",
      32,
    ),
  );
  const salt = Buffer.concat([oneTime, fromBase64(publicKey)]);
  const secretOfBoth = Buffer.concat([shared, sender]);
  const key = Buffer.from(hkdfSync("sha256", secretOfBoth, salt, "copypaste entry v1", 32));
  const body = bytes.subarray(POINT_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, body.subarray(0, IV_BYTES));
  decipher.setAAD(Buffer.from(JSON.stringify(["copypaste entry v1", id])));
  decipher.setAuthTag(body.subarray(-TAG_BYTES));
  const text = Buffer.concat([
    decipher.update(body.subarray(IV_BYTES, -TAG_BYTES)),
    decipher.final(),
  ]);
  return text.toString("utf8");
}

describe("an entry key pair", () => {
  it("is a P-256 point, uncompressed, and its private key's 32 bytes", async () => {
    const pair = await newEntryKeyPair();
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(pair.privateKey);
    expect(pair.publicKey).toBe(toBase64(ecdh.getPublicKey()));
    expect(pair.publicKey).toHaveLength(ENTRY_PUBLIC_KEY_LENGTH);
    expect(pair.privateKey).toHaveLength(32);
  });

  it("is refused when the platform exports a private key without its scalar", async () => {
    vi.spyOn(crypto.subtle, "exportKey").mockResolvedValue({ kty: "EC" });
    await expect(newEntryKeyPair()).rejects.toThrow("A private key has no scalar");
  });

  it("is new each time", async () => {
    const [a, b] = await Promise.all([newEntryKeyPair(), newEntryKeyPair()]);
    expect(a.publicKey).not.toBe(b.publicKey);
  });
});

describe("the entry private key", () => {
  it("is wrapped by the content key, bound to the clip key, at a wrapped key's length", async () => {
    const keys = await clipEntryKeys();
    expect(keys.wrapped).toHaveLength(WRAPPED_KEY_LENGTH);
    await expect(
      unwrapEntryPrivateKey(keys.content, keys.wrapped, newKeyId(), keys.publicKey),
    ).rejects.toMatchObject({ name: "OperationError" });
  });

  it("never opens under another content key", async () => {
    const keys = await clipEntryKeys();
    const other = await contentKey(newRootSecret());
    await expect(
      unwrapEntryPrivateKey(other, keys.wrapped, keyId, keys.publicKey),
    ).rejects.toMatchObject({ name: "OperationError" });
  });

  it("is refused beside another pair's public key, which it was not wrapped beside", async () => {
    const [keys, other] = await Promise.all([clipEntryKeys(), clipEntryKeys()]);
    await expect(
      unwrapEntryPrivateKey(keys.content, keys.wrapped, keyId, other.publicKey),
    ).rejects.toMatchObject({ name: "OperationError" });
  });

  it("can't be read back once unwrapped", async () => {
    const keys = await clipEntryKeys();
    expect(keys.opens.extractable).toBe(false);
    expect(keys.opens.usages).toEqual(["deriveBits"]);
  });

  it("is refused beside what isn't a P-256 point", async () => {
    const keys = await clipEntryKeys();
    const short = toBase64(fromBase64(keys.publicKey).subarray(1));
    await expect(unwrapEntryPrivateKey(keys.content, keys.wrapped, keyId, short)).rejects.toThrow(
      "Not an entry public key",
    );
  });
});

describe("an entry", () => {
  it("is a one-time public key, then AES-256-GCM under HKDF-SHA-256 of the shared secret and the link's key", async () => {
    const pair = await newEntryKeyPair();
    const sealed = await sealEntry(pair.publicKey, "xin chào ✓", keyId, secret);
    expect(referenceOpen(pair.privateKey, pair.publicKey, sealed, keyId, secret)).toBe(
      "xin chào ✓",
    );
  });

  it("opens with the clip's entry private key", async () => {
    const keys = await clipEntryKeys();
    const sealed = await sealEntry(keys.publicKey, "sent in", keyId, secret);
    expect(await openEntry(keys.opens, keys.publicKey, sealed, keyId, secret)).toBe("sent in");
  });

  it("is sealed under a key of its own each time", async () => {
    const keys = await clipEntryKeys();
    const [a, b] = await Promise.all([
      sealEntry(keys.publicKey, "same", keyId, secret),
      sealEntry(keys.publicKey, "same", keyId, secret),
    ]);
    expect(a.slice(0, 80)).not.toBe(b.slice(0, 80));
  });

  it("never opens with another clip's entry private key", async () => {
    const [keys, other] = await Promise.all([clipEntryKeys(), clipEntryKeys()]);
    const sealed = await sealEntry(keys.publicKey, "sent in", keyId, secret);
    await expect(
      openEntry(other.opens, other.publicKey, sealed, keyId, secret),
    ).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  it("never opens as an entry of another clip key", async () => {
    const keys = await clipEntryKeys();
    const sealed = await sealEntry(keys.publicKey, "sent in", keyId, secret);
    await expect(
      openEntry(keys.opens, keys.publicKey, sealed, newKeyId(), secret),
    ).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  // The public key seals for anyone who has it: a server's own entry is sealed with no link's
  // secret, or one it made up.
  it("never opens as another link's holder's, or as one sealed by who holds no link", async () => {
    const keys = await clipEntryKeys();
    const sealed = await sealEntry(keys.publicKey, "forged", keyId, newLinkSecret());
    await expect(
      openEntry(keys.opens, keys.publicKey, sealed, keyId, secret),
    ).rejects.toMatchObject({ name: "OperationError" });
  });

  it("seals and opens nothing with what isn't a link secret", async () => {
    const keys = await clipEntryKeys();
    await expect(sealEntry(keys.publicKey, "x", keyId, "short")).rejects.toThrow(
      "Not a link secret",
    );
    const sealed = await sealEntry(keys.publicKey, "x", keyId, secret);
    await expect(openEntry(keys.opens, keys.publicKey, sealed, keyId, "short")).rejects.toThrow(
      "Not a link secret",
    );
  });

  it("never opens once changed", async () => {
    const keys = await clipEntryKeys();
    const bytes = fromBase64(await sealEntry(keys.publicKey, "sent in", keyId, secret));
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
    await expect(
      openEntry(keys.opens, keys.publicKey, toBase64(bytes), keyId, secret),
    ).rejects.toMatchObject({ name: "OperationError" });
  });

  it("is refused for what isn't a P-256 point", async () => {
    await expect(sealEntry(toBase64(new Uint8Array(64)), "x", keyId, secret)).rejects.toThrow(
      "Not an entry public key",
    );
  });

  it("is, at its largest, the database's stored size", async () => {
    const pair = await newEntryKeyPair();
    const sealed = await sealEntry(pair.publicKey, "a".repeat(MAX_ENTRY_BYTES), keyId, secret);
    expect(sealed).toHaveLength(MAX_STORED_ENTRY_BYTES);
  });
});

describe("a write-only link's code of the entry public key", () => {
  const secret = newLinkSecret();

  it("is HMAC-SHA-256 of the clip key and the public key, under HKDF-SHA-256 of the secret", async () => {
    const { publicKey } = await newEntryKeyPair();
    const key = Buffer.from(
      hkdfSync("sha256", fromBase64url(secret), new Uint8Array(), "copypaste entry key mac v1", 32),
    );
    const data = JSON.stringify(["copypaste entry public key v1", keyId, publicKey]);
    const mac = await entryKeyMac(secret, publicKey, keyId);
    expect(mac).toBe(createHmac("sha256", key).update(data).digest("base64"));
    expect(mac).toHaveLength(ENTRY_KEY_MAC_LENGTH);
  });

  it("is the link's for the key and clip key it was made of, and for no other", async () => {
    const [{ publicKey }, other] = await Promise.all([newEntryKeyPair(), newEntryKeyPair()]);
    const mac = await entryKeyMac(secret, publicKey, keyId);
    expect(await isEntryKeyOfLink(secret, { publicKey, keyId, mac })).toBe(true);
    expect(await isEntryKeyOfLink(secret, { publicKey: other.publicKey, keyId, mac })).toBe(false);
    expect(await isEntryKeyOfLink(secret, { publicKey, keyId: newKeyId(), mac })).toBe(false);
    expect(await isEntryKeyOfLink(newLinkSecret(), { publicKey, keyId, mac })).toBe(false);
  });

  it("refuses what isn't a link secret", async () => {
    const { publicKey } = await newEntryKeyPair();
    await expect(entryKeyMac("short", publicKey, keyId)).rejects.toThrow("Not a link secret");
    await expect(isEntryKeyOfLink("short", { publicKey, keyId, mac: "" })).rejects.toThrow(
      "Not a link secret",
    );
  });
});
