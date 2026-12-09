import { createHash, hkdfSync } from "node:crypto";
import { LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import type { LinkSecretLabel } from "@copypaste/crypto/clip-keys";
import type { KeySlot } from "@copypaste/protocol/api";
import { fromBase64, toBase64 } from "#/shared/lib";

// Fake keys and wraps for the ClipEditor tests: as fast as a test needs, and as strict as AES-GCM
// where the page relies on it. A wrap opens only under the fake key that made it and for the label
// it was made for, and holds what it wraps in the clear, so a test builds a clip's slots at once.
// Each wrap is as long as the server stores, so the schemas the fakes parse with take it.

/** Fake keys by what they were made from, numbered so a seal can name its key. */
const keyIds = new Map<string, number>();
export const idOfKey = new WeakMap<CryptoKey, number>();

/** A fake key made from `madeFrom`: the same inputs give the same key, which opens only its own. */
export function fakeKeyFrom(madeFrom: string): CryptoKey {
  const id = keyIds.get(madeFrom) ?? keyIds.size + 1;
  keyIds.set(madeFrom, id);
  const key = { type: "secret", algorithm: { name: "AES-GCM" } } as CryptoKey;
  idOfKey.set(key, id);
  return key;
}

/** A 32-bit FNV-1a hash of `bytes`, which a fake wrap names its label by. */
export function fnv(bytes: Uint8Array) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash;
}

const encoder = new TextEncoder();

/**
 * `secret` wrapped under `key` for `label`, as `length` bytes of base64: the key's id and the
 * label's hash, then the secret, then zeros.
 */
function fakeWrap(key: CryptoKey, label: unknown, secret: Uint8Array, length: number) {
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, idOfKey.get(key) ?? 0);
  view.setUint32(4, fnv(encoder.encode(JSON.stringify(label))));
  bytes.set(secret, 8);
  return toBase64(bytes);
}

/** The secret `fakeWrap` wrapped, `size` bytes; throws as AES-GCM does under another key, label. */
function fakeUnwrap(key: CryptoKey, label: unknown, wrapped: string, size: number) {
  const bytes = fromBase64(wrapped);
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const fits =
    view.getUint32(0) === (idOfKey.get(key) ?? 0) &&
    view.getUint32(4) === fnv(encoder.encode(JSON.stringify(label)));
  if (!fits) throw new DOMException("Unreadable", "OperationError");
  return bytes.slice(8, 8 + size);
}

/** A slot's wrap of a root secret, a wrapped file key: 60 bytes, as `WRAPPED_KEY_LENGTH` holds. */
const WRAPPED_BYTES = 60;
/** A sealed link secret: 51 bytes, as `SEALED_LINK_SECRET_LENGTH` holds. */
const SEALED_SECRET_BYTES = 51;
const ROOT_BYTES = 32;
const SECRET_CHARS = 22;

type SlotLabel = { slug: string; keyId: string; slotId: string; kind: "passphrase" | "link" };

/** The key id each slot's wrap was made for, by the wrap: a test may copy a slot to another key. */
const slotKeyIds = new Map<string, string>();

/** The key id the slot `wrappedRoot` was wrapped for; undefined for one no fake made. */
export const slotKeyIdOf = (wrappedRoot: string) => slotKeyIds.get(wrappedRoot);

export function fakeWrapRoot(wrap: CryptoKey, root: Uint8Array, label: SlotLabel) {
  const wrapped = fakeWrap(wrap, ["slot", label], root, WRAPPED_BYTES);
  slotKeyIds.set(wrapped, label.keyId);
  return wrapped;
}

export const fakeUnwrapRoot = (unwrap: CryptoKey, wrapped: string, label: SlotLabel) =>
  fakeUnwrap(unwrap, ["slot", label], wrapped, ROOT_BYTES);

export const fakeWrapFileKey = (content: CryptoKey, fileKey: Uint8Array, keyId: string) =>
  fakeWrap(content, ["file key", keyId], fileKey, WRAPPED_BYTES);

export const fakeUnwrapFileKey = (content: CryptoKey, wrapped: string, keyId: string) =>
  fakeUnwrap(content, ["file key", keyId], wrapped, ROOT_BYTES);

/** Which slot or link a sealed secret is bound to, as `sealLinkSecret` takes it. */
type SecretLabel = LinkSecretLabel;

export const fakeSealSecret = (secrets: CryptoKey, secret: string, label: SecretLabel) =>
  fakeWrap(secrets, ["link secret", label], encoder.encode(secret), SEALED_SECRET_BYTES);

export const fakeOpenSecret = (secrets: CryptoKey, sealed: string, label: SecretLabel) =>
  new TextDecoder().decode(fakeUnwrap(secrets, ["link secret", label], sealed, SECRET_CHARS));

/**
 * The fake bytes of the content key a root secret makes (`contentKeyBits`): another 32 bytes than
 * the root's, as HKDF gives, so a read slot wrapping the root instead opens to no content key.
 */
export const fakeContentKeyBits = (root: Uint8Array) =>
  Uint8Array.from(createHash("sha256").update("content").update(root).digest());

/** The fake content key whose bytes are `bits` (`importContentKey`). */
const fakeContentKeyOf = (bits: Uint8Array) => fakeKeyFrom(`content:${toBase64(bits)}`);

/** The fake content key a root secret makes. */
export const fakeContentKey = (root: Uint8Array) => fakeContentKeyOf(fakeContentKeyBits(root));

/** The fake key a root secret seals its links' secrets under (`linkSecretsKey`). */
export const fakeLinkSecretsKey = (root: Uint8Array) => fakeKeyFrom(`secrets:${toBase64(root)}`);

/** The fake read slot key a read-only link's secret makes; throws for no secret. */
export function fakeReadSlotKey(secret: string) {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  return fakeKeyFrom(`read:${secret}`);
}

export const fakeWrapContentKey = (wrap: CryptoKey, bits: Uint8Array, keyId: string) =>
  fakeWrap(wrap, ["content key", keyId], bits, WRAPPED_BYTES);

/** The content key a fake read slot wraps; throws as AES-GCM does under another key or clip key. */
export const fakeUnwrapContentKey = (unwrap: CryptoKey, wrapped: string, keyId: string) =>
  fakeContentKeyOf(fakeUnwrap(unwrap, ["content key", keyId], wrapped, ROOT_BYTES));

/** The fake entry public key of a private key: a point's size, made of the key's hash alone. */
const fakeEntryPublicKeyOf = (privateKey: Uint8Array) => {
  const half = createHash("sha256").update("entry").update(privateKey).digest();
  return toBase64(Uint8Array.from([4, ...half, ...half]));
};

/** A fake entry key pair (`newEntryKeyPair`): new each time, its public key of the stored size. */
export function fakeEntryKeyPair() {
  const privateKey = crypto.getRandomValues(new Uint8Array(ROOT_BYTES));
  return { publicKey: fakeEntryPublicKeyOf(privateKey), privateKey };
}

export const fakeWrapEntryPrivateKey = (
  content: CryptoKey,
  privateKey: Uint8Array,
  keyId: string,
) => fakeWrap(content, ["entry private key", keyId], privateKey, WRAPPED_BYTES);

/**
 * The fake entry private key wrapped for a clip key (`unwrapEntryPrivateKey`), the pair of
 * `publicKey`; throws as the cipher does under another content key or clip key, or beside another
 * pair's public key.
 */
export function fakeUnwrapEntryPrivateKey(
  content: CryptoKey,
  wrapped: string,
  keyId: string,
  publicKey: string,
) {
  const privateKey = fakeUnwrap(content, ["entry private key", keyId], wrapped, ROOT_BYTES);
  if (fakeEntryPublicKeyOf(privateKey) !== publicKey) throw new DOMException("Bad", "DataError");
  return fakeKeyFrom(`entry:${publicKey}`);
}

/**
 * A fake entry sealed to an entry public key for a clip key by the holder of the write-only link
 * `secret` (`sealEntry`): base64, as stored. Throws for what isn't a link secret.
 */
export function fakeSealEntry(publicKey: string, text: string, keyId: string, secret: string) {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  return toBase64(encoder.encode(JSON.stringify(["entry", publicKey, keyId, secret, text])));
}

/**
 * The text of a fake entry (`openEntry`); throws as the cipher does under another pair's private
 * key, for another clip key, for one sealed by another link's holder than `secret`'s, or for what
 * isn't an entry.
 */
export function fakeOpenEntry(
  privateKey: CryptoKey,
  publicKey: string,
  sealed: string,
  keyId: string,
  secret: string,
): string {
  const unreadable = () => new DOMException("Unreadable", "OperationError");
  let opened: unknown;
  try {
    opened = JSON.parse(new TextDecoder().decode(fromBase64(sealed)));
  } catch {
    throw unreadable();
  }
  if (!Array.isArray(opened)) throw unreadable();
  const [label, sealedTo, sealedFor, sealedBy, text] = opened as unknown[];
  const fits =
    label === "entry" &&
    sealedTo === publicKey &&
    sealedFor === keyId &&
    sealedBy === secret &&
    idOfKey.get(privateKey) === idOfKey.get(fakeKeyFrom(`entry:${publicKey}`));
  if (!fits || typeof text !== "string") throw unreadable();
  return text;
}

/**
 * The fake code a write-only link's secret makes of an entry public key for a clip key
 * (`entryKeyMac`): of the stored size, another for any other secret, key or clip key.
 */
export function fakeEntryKeyMac(secret: string, publicKey: string, keyId: string) {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  const made = JSON.stringify(["entry key mac", secret, publicKey, keyId]);
  return createHash("sha256").update(made).digest("base64");
}

/** The write proof a root secret makes: HKDF-SHA-256 as `writeProof` makes it, at once. */
export const proofOfRoot = (root: Uint8Array) =>
  Buffer.from(hkdfSync("sha256", root, new Uint8Array(), "copypaste write v1", 32)).toString(
    "base64url",
  );

/** The fake slot key a passphrase makes for a slot salted `salt`, at `iterations`. */
export const fakePassphraseSlotKey = (passphrase: string, salt: string, iterations: number) =>
  fakeKeyFrom(`slot:${iterations}:${salt}:${passphrase}`);

/** The fake slot key a link's secret makes for a slot salted `salt`; throws for no secret. */
export function fakeLinkSlotKey(secret: string, salt: string) {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  return fakeKeyFrom(`link:${secret}:${salt}`);
}

/** The root secret of the clip key `keyId` a test's clip is under: the same for one key id. */
export const rootOfKeyId = (keyId: string) =>
  Uint8Array.from(createHash("sha256").update(keyId).digest());

/** The salt of a test clip's passphrase slot, and of its link slot. */
export const PASSPHRASE_SALT = "cGFzc3BocmFzZS1zYWx0IQ==";
export const LINK_SALT = "bGluay1zbG90LXNhbHQhIQ==";
/** The ids of a test clip's passphrase slot, and of its link slot. */
const PASSPHRASE_SLOT_ID = "00000000-0000-4000-8000-00000000a001";
const LINK_SLOT_ID = "00000000-0000-4000-8000-00000000a002";

/** A slot's salt made of `seed`: 16 bytes of base64, as a slot holds one. */
export const saltOf = (seed: string) =>
  toBase64(Uint8Array.from(createHash("sha256").update(seed).digest().subarray(0, 16)));

/**
 * The passphrase slot of the clip key `keyId` of the test clip `slug`, opened by `passphrase`,
 * salted `salt`: a passphrase changed, rather than kept through a new key, has a salt of its own.
 */
export function passphraseSlotOf(
  keyId: string,
  passphrase: string,
  iterations: number,
  { slug = "my-clip", salt = PASSPHRASE_SALT }: { slug?: string; salt?: string } = {},
): KeySlot {
  const label = { slug, keyId, slotId: PASSPHRASE_SLOT_ID, kind: "passphrase" } as const;
  const kek = fakePassphraseSlotKey(passphrase, salt, iterations);
  return {
    slotId: PASSPHRASE_SLOT_ID,
    kind: "passphrase",
    salt,
    kdfIterations: iterations,
    wrappedRoot: fakeWrapRoot(kek, rootOfKeyId(keyId), label),
    sealedSecret: null,
  };
}

/** The link slot of the clip key `keyId` of the test clip `slug`, opened by `secret`. */
export function linkSlotOf(keyId: string, secret: string, slug = "my-clip"): KeySlot {
  const label = { slug, keyId, slotId: LINK_SLOT_ID, kind: "link" } as const;
  const root = rootOfKeyId(keyId);
  const secretLabel = { keyId, slotId: LINK_SLOT_ID };
  return {
    slotId: LINK_SLOT_ID,
    kind: "link",
    salt: LINK_SALT,
    kdfIterations: null,
    wrappedRoot: fakeWrapRoot(fakeLinkSlotKey(secret, LINK_SALT), root, label),
    sealedSecret: fakeSealSecret(fakeLinkSecretsKey(root), secret, secretLabel),
  };
}

/**
 * The entry key pair of a clip a test's fixture keys under `keyId`, which no create sent: made of
 * the key id alone, its private key wrapped by that key's content key as a device wraps one.
 */
export function fixtureEntryKey(keyId: string) {
  const privateKey = Uint8Array.from(createHash("sha256").update(`entry:${keyId}`).digest());
  const content = fakeContentKey(rootOfKeyId(keyId));
  return {
    publicKey: fakeEntryPublicKeyOf(privateKey),
    wrappedPrivateKey: fakeWrapEntryPrivateKey(content, privateKey, keyId),
  };
}
