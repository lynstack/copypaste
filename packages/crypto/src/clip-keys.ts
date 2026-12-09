// An encrypted clip's keys. A random root secret is the clip's one secret: its content key and
// its write proof derive from it, and each way to open the clip (a passphrase, a secret link) is
// a slot that wraps it under a key of its own. A read-only link's read slot wraps the content key
// alone, so its holder reads the clip but never makes its write proof; the links' secrets, which
// open the root secret's slots, are sealed under a key of their own that the root secret alone
// makes, never under the content key. Every wrap is bound by its
// associated data to the clip, clip key or slot it is for, so no wrap of one opens as another's;
// the labels come from the server, so the caller checks they are the clip's it asked for.

import type { LinkKind } from "@copypaste/core/access";
import { LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import { fromBase64, fromBase64url, toBase64, toBase64url } from "./base64.ts";
import { hkdfBits } from "./hkdf.ts";
import { decryptBytes, encryptBytes } from "./passphrase-cipher.ts";

/** A root secret's size: 256 bits. */
export const ROOT_SECRET_BYTES = 32;
/** A file key's size: 256 bits, an AES-256-GCM key. */
export const FILE_KEY_BYTES = 32;
const KEY_ID_BYTES = 16;

// HKDF's `info` of each key a root secret or a link's secret makes: one derivation never meets
// another's key.
const INFO = {
  content: "copypaste content v1",
  writeProof: "copypaste write v1",
  linkSlot: "copypaste link slot v1",
  linkAuth: "copypaste link auth v1",
  readSlot: "copypaste read slot v1",
  linkSecrets: "copypaste link secrets v1",
} as const;

// The label each wrap's associated data starts with, naming what was sealed.
const SEALED = {
  slot: "copypaste slot v1",
  fileKey: "copypaste file key v1",
  linkSecret: "copypaste link secret v1",
  contentKey: "copypaste content key v1",
} as const;

/**
 * What a clip's content key seals: its text, its doc's state and updates, a snapshot of the doc,
 * a device's caret, and text a tab keeps as a draft.
 */
export type ContentItem = "text" | "doc" | "snapshot" | "cursor" | "draft";

// Each item's label: an item sealed as one kind never opens as another.
const CONTENT_ITEM: Readonly<Record<ContentItem, string>> = {
  text: "copypaste text v1",
  doc: "copypaste doc v1",
  snapshot: "copypaste snapshot v1",
  cursor: "copypaste cursor v1",
  draft: "copypaste draft v1",
};
// What a file's own key seals: its name and type, and each chunk of its bytes.
const FILE_ITEM = {
  fileMeta: "copypaste file meta v1",
  fileBytes: "copypaste file bytes v1",
} as const;

/** How a slot's key is made: from a passphrase by PBKDF2, or from a link's secret by HKDF. */
export type SlotKind = "passphrase" | "link";

/**
 * Which slot a wrapped root secret is in: the clip's name (`slug`, as `normalizeSlug` gives it),
 * the clip key's id, the slot's id and its kind. The name keeps a server from serving a clip's
 * slots and text under another name that opens with the same passphrase.
 */
export type SlotLabel = { slug: string; keyId: string; slotId: string; kind: SlotKind };

/**
 * A slot's key, as two keys of one secret: `wrap` seals a root secret into the slot, `unwrap`
 * opens it. A device that keeps only `unwrap` gets the root secret, so it may read and write the
 * clip, but can't seal a root secret into this slot again. Neither is extractable.
 */
export type SlotKeys = { wrap: CryptoKey; unwrap: CryptoKey };

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** A new root secret: 32 random bytes, which never leave the device but wrapped in a slot. */
export function newRootSecret(): Uint8Array<ArrayBuffer> {
  return randomBytes(ROOT_SECRET_BYTES);
}

/** A new clip key's id: 16 random bytes, base64. Public: it names the key, revealing nothing. */
export function newKeyId(): string {
  return toBase64(randomBytes(KEY_ID_BYTES));
}

/** A new file key: 32 random bytes, which the clip stores only wrapped by its content key. */
export function newFileKey(): Uint8Array<ArrayBuffer> {
  return randomBytes(FILE_KEY_BYTES);
}

/**
 * The associated data of a sealed item: its label and the ids it belongs to, as the UTF-8 of a
 * JSON array, so no two lists of strings give the same bytes.
 */
export function associatedData(label: string, ids: readonly string[]): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(JSON.stringify([label, ...ids]));
}

/**
 * The associated data `item` is sealed with under the content key of the clip key `keyId`: its
 * label and that id, so no item opens as another kind, nor under another clip key.
 */
export const contentItemData = (item: ContentItem, keyId: string) =>
  associatedData(CONTENT_ITEM[item], [keyId]);

/**
 * The associated data a file's name and type are sealed with under the file's own key: their
 * label alone, as a file keeps its key through a new clip key, and no two files share one.
 */
export const fileMetaData = () => associatedData(FILE_ITEM.fileMeta, []);

/**
 * The associated data chunk `index` (from 0) of a file's bytes is sealed with under the file's own
 * key: the bytes' label, the chunk's place, and whether it is the `last`. So no chunk opens in
 * another's place nor as the file's name, and a file cut short, or with chunks added, doesn't
 * open.
 */
export const fileChunkData = (index: number, last: boolean) =>
  associatedData(FILE_ITEM.fileBytes, [String(index), last ? "last" : "more"]);

const aesKey = (bits: BufferSource, usages: KeyUsage[]) =>
  crypto.subtle.importKey("raw", bits, "AES-GCM", false, usages);

/**
 * The bytes of the content key `root` makes (HKDF-SHA-256), which a read-only link's read slot
 * wraps (`wrapContentKey`); held only to wrap them.
 */
export async function contentKeyBits(
  root: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await hkdfBits(root, new Uint8Array(), INFO.content));
}

/** The content key whose bytes are `bits`: it seals the clip's text, updates and file keys. */
function importContentKey(bits: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return aesKey(bits, ["encrypt", "decrypt"]);
}

/** The content key `root` makes (`contentKeyBits`), not extractable. */
export async function contentKey(root: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return importContentKey(await contentKeyBits(root));
}

/**
 * The key `root` makes (HKDF-SHA-256) that seals the clip's links' secrets (`sealLinkSecret`), not
 * extractable. Apart from the content key, which a read-only link's holder gets: a secret link's
 * secret opens a slot of the root secret, so only who holds the root secret may open one.
 */
export async function linkSecretsKey(root: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return aesKey(await hkdfBits(root, new Uint8Array(), INFO.linkSecrets), ["encrypt", "decrypt"]);
}

/**
 * The write proof `root` makes (HKDF-SHA-256), base64url: sent with each change to the clip, of
 * which the server keeps only a hash. It opens nothing.
 */
export async function writeProof(root: Uint8Array<ArrayBuffer>): Promise<string> {
  return toBase64url(new Uint8Array(await hkdfBits(root, new Uint8Array(), INFO.writeProof)));
}

async function slotKeys(bits: ArrayBuffer): Promise<SlotKeys> {
  const [wrap, unwrap] = await Promise.all([aesKey(bits, ["encrypt"]), aesKey(bits, ["decrypt"])]);
  return { wrap, unwrap };
}

/**
 * A passphrase slot's keys, by PBKDF2-SHA-256 under the slot's `salt` (base64); deliberately
 * slow. `iterations`: `KDF_ITERATIONS` for a new slot, the slot's own count to open one.
 */
export async function passphraseSlotKeys(
  passphrase: string,
  salt: string,
  iterations: number,
): Promise<SlotKeys> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const params = { name: "PBKDF2", salt: fromBase64(salt), iterations, hash: "SHA-256" };
  return slotKeys(await crypto.subtle.deriveBits(params, material, 256));
}

/**
 * A link slot's keys, by HKDF-SHA-256 from the link's `secret` (`LINK_SECRET_PATTERN`) under the
 * slot's `salt` (base64): fast, as a random secret needs no stretching. Throws when `secret`
 * isn't one.
 */
export async function linkSlotKeys(secret: string, salt: string): Promise<SlotKeys> {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  return slotKeys(await hkdfBits(fromBase64url(secret), fromBase64(salt), INFO.linkSlot));
}

/**
 * A read-only link's read slot keys, by HKDF-SHA-256 from the link's `secret`
 * (`LINK_SECRET_PATTERN`): a random secret needs neither stretching nor salt, and its own `info`
 * keeps it apart from the token the secret makes (`linkAuthToken`). Throws when `secret` isn't one.
 */
export async function readSlotKeys(secret: string): Promise<SlotKeys> {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  return slotKeys(await hkdfBits(fromBase64url(secret), new Uint8Array(), INFO.readSlot));
}

/**
 * The token a read-only or write-only link's `secret` (`LINK_SECRET_PATTERN`) makes
 * (HKDF-SHA-256), base64url: sent in place of the clip's name, of which the server keeps only a
 * hash. It opens nothing: what the secret's slot opens, the server never learns. Throws when
 * `secret` isn't one.
 */
export async function linkAuthToken(secret: string): Promise<string> {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  const bits = await hkdfBits(fromBase64url(secret), new Uint8Array(), INFO.linkAuth);
  return toBase64url(new Uint8Array(bits));
}

const slotData = ({ slug, keyId, slotId, kind }: SlotLabel) =>
  associatedData(SEALED.slot, [slug, keyId, slotId, kind]);

/** `root` sealed into the slot `label` names, under the slot's `wrap` key; base64. */
export async function wrapRootSecret(
  wrap: CryptoKey,
  root: Uint8Array<ArrayBuffer>,
  label: SlotLabel,
): Promise<string> {
  return toBase64(await encryptBytes(wrap, root, slotData(label)));
}

/**
 * The root secret in the slot `label` names. Throws (an `OperationError`) under another slot's
 * key, a wrong passphrase or secret among them, or when `wrapped` was sealed for another slot.
 */
export async function unwrapRootSecret(
  unwrap: CryptoKey,
  wrapped: string,
  label: SlotLabel,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await decryptBytes(unwrap, fromBase64(wrapped), slotData(label)));
}

// A file key is bound to the clip key alone: its file's name and bytes are sealed under it, so a
// key moved to another file's row opens nothing of that file.
const fileKeyData = (keyId: string) => associatedData(SEALED.fileKey, [keyId]);

/** `fileKey` wrapped by the content key of the clip key `keyId`; base64. */
export async function wrapFileKey(
  content: CryptoKey,
  fileKey: Uint8Array<ArrayBuffer>,
  keyId: string,
): Promise<string> {
  return toBase64(await encryptBytes(content, fileKey, fileKeyData(keyId)));
}

/**
 * The file key wrapped under the clip key `keyId`, as bytes, to wrap again under a new content
 * key: a file keeps its key through a new root secret, so whoever held it still opens the file.
 * Throws under another content key, or when `wrapped` was sealed under another clip key.
 */
export async function unwrapFileKey(
  content: CryptoKey,
  wrapped: string,
  keyId: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await decryptBytes(content, fromBase64(wrapped), fileKeyData(keyId)));
}

/** The AES-256-GCM key a file's bytes, name and type are sealed with; not extractable. */
export function fileCipherKey(fileKey: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return aesKey(fileKey, ["encrypt", "decrypt"]);
}

// A read slot is bound to the clip key alone: a read-only link's holder knows no name nor slot id
// to bind it to, and its key, made from the link's own secret, opens no other link's slot.
const contentKeyData = (keyId: string) => associatedData(SEALED.contentKey, [keyId]);

/**
 * The content key's bytes (`contentKeyBits`) of the clip key `keyId`, wrapped into a read-only
 * link's read slot under its `wrap` key (`readSlotKeys`); base64.
 */
export async function wrapContentKey(
  wrap: CryptoKey,
  bits: Uint8Array<ArrayBuffer>,
  keyId: string,
): Promise<string> {
  return toBase64(await encryptBytes(wrap, bits, contentKeyData(keyId)));
}

/**
 * The content key a read-only link's read slot wraps for the clip key `keyId`, not extractable.
 * Throws (an `OperationError`) under another link's key, or when `wrapped` was wrapped for
 * another clip key.
 */
export async function unwrapContentKey(
  unwrap: CryptoKey,
  wrapped: string,
  keyId: string,
): Promise<CryptoKey> {
  const bits = await decryptBytes(unwrap, fromBase64(wrapped), contentKeyData(keyId));
  return importContentKey(new Uint8Array(bits));
}

/**
 * Which link a sealed secret is the secret of: the clip key's id, and either the id of the slot a
 * secret link (k1) opens, or the id and kind of a read-only or write-only link (`clip_links`).
 */
export type LinkSecretLabel = { keyId: string } & (
  | { slotId: string; linkId?: never; kind?: never }
  | { linkId: string; kind: LinkKind; slotId?: never }
);

const linkSecretData = (label: LinkSecretLabel) =>
  associatedData(
    SEALED.linkSecret,
    label.slotId === undefined
      ? [label.keyId, "link", label.linkId, label.kind]
      : [label.keyId, "slot", label.slotId],
  );

/**
 * A link's `secret` sealed for the slot or the link `label` names by the clip key's links' secrets
 * key (`linkSecretsKey`), so every device that holds the clip's root secret can give the full link
 * again; base64. Bound to that one slot or link, so no server can hand one link's secret out as
 * another's.
 */
export async function sealLinkSecret(
  secrets: CryptoKey,
  secret: string,
  label: LinkSecretLabel,
): Promise<string> {
  const bytes = new TextEncoder().encode(secret);
  return toBase64(await encryptBytes(secrets, bytes, linkSecretData(label)));
}

/**
 * The link secret sealed for the slot or link `label` names. Throws under another links' secrets
 * key (a content key among them), or when `sealed` was sealed for another slot or link.
 */
export async function openLinkSecret(
  secrets: CryptoKey,
  sealed: string,
  label: LinkSecretLabel,
): Promise<string> {
  const bytes = await decryptBytes(secrets, fromBase64(sealed), linkSecretData(label));
  return new TextDecoder().decode(bytes);
}
