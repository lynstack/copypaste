import { type ContentItem, contentItemData } from "@copypaste/crypto/clip-keys";
import { KDF_ITERATIONS } from "#/shared/config";
import type * as SharedCrypto from "#/shared/crypto";
import { fromBase64, toBase64 } from "#/shared/lib";
import {
  fakeContentKey,
  fakeContentKeyBits,
  fakeEntryKeyMac,
  fakeEntryKeyPair,
  fakeKeyFrom,
  fakeLinkSecretsKey,
  fakeLinkSlotKey,
  fakeOpenEntry,
  fakeOpenSecret,
  fakePassphraseSlotKey,
  fakeReadSlotKey,
  fakeSealEntry,
  fakeSealSecret,
  fakeUnwrapContentKey,
  fakeUnwrapEntryPrivateKey,
  fakeUnwrapFileKey,
  fakeUnwrapRoot,
  fakeWrapContentKey,
  fakeWrapEntryPrivateKey,
  fakeWrapFileKey,
  fakeWrapRoot,
  fnv,
  idOfKey,
  linkSlotOf,
  PASSPHRASE_SALT,
  passphraseSlotOf,
  proofOfRoot,
  rootOfKeyId,
} from "./fake-keys";
import { clipFixture, LINK_SECRET, world } from "./fake-world";

/**
 * What fakeCrypto's `encryptBytes` puts in front of the bytes, as AES-GCM's IV and tag would:
 * 28 bytes no Yjs encoding starts with, so sealed bytes can be told from unencrypted ones. The
 * first four mark them; the next five name the fake key that sealed them, or no key (all marks),
 * and the five after the associated data they are bound to: a hash of it, none (`AAD_NONE`), or
 * any (all marks), for bytes a test sealed itself.
 */
const FAKE_SEAL_BYTES = 28;
const FAKE_SEAL_MARK = 0xff;
const FAKE_MARK_BYTES = 4;
const KEY_NAMED = 0x00;
const AAD_AT = FAKE_MARK_BYTES + 5;
const AAD_NAMED = 0x00;
const AAD_NONE = 0x01;

/** A hash of `aad`'s bytes, which a fake seal names its associated data by; null for none. */
function aadHash(aad: BufferSource | undefined) {
  if (!aad) return null;
  const view = ArrayBuffer.isView(aad) ? aad : new Uint8Array(aad);
  return fnv(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
}

/** The content key of the clip key `keyId` a test's clip is under (`rootOfKeyId`). */
export const contentKeyOf = (keyId: string) => fakeContentKey(rootOfKeyId(keyId));

/**
 * The clip key `keyId` a test's clip is under, as a tab holds it once it opened the clip's
 * passphrase slot with `passphrase` (`passphraseSlotOf`).
 */
export function heldKeyOf(keyId: string, passphrase: string): SharedCrypto.HeldKey {
  const root = rootOfKeyId(keyId);
  const kek = fakePassphraseSlotKey(passphrase, PASSPHRASE_SALT, KDF_ITERATIONS);
  return {
    key: fakeContentKey(root),
    keyId,
    root,
    secrets: fakeLinkSecretsKey(root),
    proof: proofOfRoot(root),
    opener: { kind: "passphrase", salt: PASSPHRASE_SALT, keys: { wrap: kek, unwrap: kek } },
    slots: [passphraseSlotOf(keyId, passphrase, KDF_ITERATIONS)],
  };
}

/**
 * A clip opened by a secret link's `secret` alone, under the clip key `keyId`, its text "hello"
 * sealed under that key only.
 */
export function linkClip(secret = LINK_SECRET, keyId = "keyidkeyidkeyid0") {
  const id = idOfKey.get(contentKeyOf(keyId));
  return clipFixture({
    encrypted: true,
    keyId,
    keySlots: [linkSlotOf(keyId, secret)],
    content: `enc#${id}:hello`,
  });
}

/** The fake key `bytes` name as sealing them; null for bytes sealed under no named key. */
function sealedUnder(bytes: Uint8Array) {
  if (bytes[FAKE_MARK_BYTES] !== KEY_NAMED) return null;
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(FAKE_MARK_BYTES + 1);
}

/**
 * Bytes sealed under `key` and bound to `aad`, as AES-GCM binds them: "any" binds them to whatever
 * a reader names, for bytes a test sealed itself.
 */
function fakeEncrypt(
  bytes: Uint8Array,
  key: CryptoKey | undefined,
  aad: BufferSource | undefined | "any",
) {
  const sealed = new Uint8Array(FAKE_SEAL_BYTES + bytes.length).fill(
    FAKE_SEAL_MARK,
    0,
    FAKE_SEAL_BYTES,
  );
  const id = key && idOfKey.get(key);
  if (id !== undefined) {
    sealed[FAKE_MARK_BYTES] = KEY_NAMED;
    new DataView(sealed.buffer).setUint32(FAKE_MARK_BYTES + 1, id);
  }
  const hash = aad === "any" ? null : aadHash(aad);
  if (hash !== null) {
    sealed[AAD_AT] = AAD_NAMED;
    new DataView(sealed.buffer).setUint32(AAD_AT + 1, hash);
  } else if (aad !== "any") {
    sealed[AAD_AT] = AAD_NONE;
  }
  sealed.set(bytes, FAKE_SEAL_BYTES);
  return sealed;
}

/**
 * Whether `key` opens `sealed` with `aad`, as AES-GCM checks both, bytes bound to none opening
 * only with none: a key a test made itself, with no name, and bytes a test sealed itself, under
 * none and bound to any, stand for the clip's key and any item of it.
 */
function opens(key: CryptoKey, sealed: Uint8Array, aad: BufferSource | undefined) {
  const id = idOfKey.get(key);
  const under = sealedUnder(sealed);
  const keyFits = id === undefined || under === null || id === under;
  const binding = sealed[AAD_AT];
  if (binding === AAD_NONE) return keyFits && aad === undefined;
  if (binding !== AAD_NAMED) return keyFits;
  const boundTo = new DataView(sealed.buffer, sealed.byteOffset).getUint32(AAD_AT + 1);
  return keyFits && aadHash(aad) === boundTo;
}

/**
 * Whether text sealed as `payload` opens with `aad`, as AES-GCM checks it: text the tab sealed only
 * with the associated data it was sealed with (`world.textBoundTo`), text a test wrote with any.
 */
function textOpensWith(payload: string, aad: BufferSource | undefined) {
  const boundTo = world.textBoundTo.get(payload);
  return !boundTo || boundTo.has(aadHash(aad));
}

/** Whether base64 bytes were sealed under fakeCrypto, whatever a message says of them. */
export function isFakeSealed(sealed: string) {
  const bytes = fromBase64(sealed);
  return (
    bytes.length >= FAKE_SEAL_BYTES &&
    bytes.subarray(0, FAKE_MARK_BYTES).every((b) => b === FAKE_SEAL_MARK)
  );
}

/**
 * Bytes sealed as the tab seals them under fakeCrypto: base64, behind 28 bytes if encrypted, and
 * then bound to an item of a clip key when `as` names one (`contentItemData`), as a tab binds
 * them; with none, they open as any item.
 */
export function fakeSeal(
  bytes: Uint8Array,
  encrypted: boolean,
  as?: { item: ContentItem; keyId: string },
) {
  if (!encrypted) return toBase64(bytes);
  return toBase64(fakeEncrypt(bytes, undefined, as ? contentItemData(as.item, as.keyId) : "any"));
}

/** The bytes `fakeSeal` (or a tab under fakeCrypto) sealed. */
export function fakeOpen(sealed: string, encrypted: boolean) {
  return fromBase64(sealed).slice(encrypted ? FAKE_SEAL_BYTES : 0);
}

/** The real `newTabKeys`, which `fakeCrypto` takes from the module it fakes. */
let newTabKeys: (() => SharedCrypto.TabKeys) | null = null;
const keysOfTabs = new WeakMap<object, SharedCrypto.TabKeys>();

/** The keys the tab `world.tab` holds. */
export function tabKeysHere(): SharedCrypto.TabKeys {
  const known = keysOfTabs.get(world.tab);
  if (known) return known;
  if (!newTabKeys) throw new Error("Mock #/shared/crypto with fakeCrypto first");
  const keys = newTabKeys();
  keysOfTabs.set(world.tab, keys);
  return keys;
}

/** Opens a fresh tab, as a reload does: it holds only a handed-over key. */
export function newTab() {
  world.tab = {};
  world.otherTabs.push(world.tab);
  if (world.handedOver) tabKeysHere().hold("my-clip", world.handedOver);
}

/** Runs `run` in each tab the test opened. */
export function inEveryTab(run: () => void) {
  const thisTab = world.tab;
  for (const tab of [thisTab, ...world.otherTabs]) {
    world.tab = tab;
    run();
  }
  world.tab = thisTab;
}

/** Runs `open` (rendering an editor) in another browser tab. */
export function inAnotherTab<T>(open: () => T): T {
  const thisTab = world.tab;
  newTab();
  try {
    return open();
  } finally {
    world.tab = thisTab;
  }
}

/** The passphrase `handOverKey` derives the clip's key from unless told another. */
export const HANDED_PASSPHRASE = "the old passphrase";

/**
 * Hands every tab the test clip's key `keyId`, as creating the clip does the tab it was made in,
 * opened as through a passphrase slot of `passphrase`.
 */
export function handOverKey(keyId = "keyidkeyidkeyid0", passphrase = HANDED_PASSPHRASE) {
  world.handedOver = { ...heldKeyOf(keyId, passphrase), createdAt: null, keptAt: Date.now() };
  tabKeysHere().hold("my-clip", world.handedOver);
}

function announceKeyChange() {
  for (const watcher of world.keyWatchers) watcher();
}

/**
 * Text fakeCrypto sealed: "enc:" and the text, or "enc#<key>:" under a fake key it names, which
 * alone opens it. Text a test sealed itself names none and stands for the clip's key.
 */
const SEALED_TEXT = /^enc(?:#(\d+))?:/;

/** The text `sealed` holds, as fakeCrypto sealed it, whichever key it names. */
export const fakeOpenText = (sealed: string) => sealed.replace(SEALED_TEXT, "");

/**
 * Fake encryption ("enc:" + text) whose speed a test controls: `world.slowEncryptMs` slows
 * encrypting, `world.decryptHold` holds decrypting bytes.
 */
export function fakeCrypto(actual: typeof SharedCrypto): typeof SharedCrypto {
  newTabKeys = actual.newTabKeys;
  return {
    ...actual,
    tabKeys: () => tabKeysHere(),
    storeKey: async (slug: string, stored: SharedCrypto.StoredKey) => {
      if (world.keyStoreFails) throw new DOMException("Refused", "InvalidStateError");
      world.keyStoresBegun++;
      if (world.keyStoreGate) await world.keyStoreGate;
      world.storedKeys.set(slug, stored);
      announceKeyChange();
    },
    loadStoredKey: async (slug: string, now = Date.now()) => {
      if (world.keyStoreFails) throw new DOMException("Refused", "InvalidStateError");
      const stored = world.storedKeys.get(slug);
      return stored && stored.until > now ? stored : null;
    },
    forgetStoredKey: async (slug: string, salt: string) => {
      if (world.keyStoreFails) throw new DOMException("Refused", "InvalidStateError");
      if (world.storedKeys.get(slug)?.slot.salt === salt) world.storedKeys.delete(slug);
      announceKeyChange();
    },
    forgetStoredKeyIf: async (slug: string, drops: (stored: SharedCrypto.StoredKey) => boolean) => {
      if (world.keyStoreFails) throw new DOMException("Refused", "InvalidStateError");
      const stored = world.storedKeys.get(slug);
      if (stored && drops(stored)) world.storedKeys.delete(slug);
      announceKeyChange();
    },
    // Every tab of the fake browser hears every change, its own too, as BroadcastChannel's do.
    watchStoredKey: (_slug: string, onChange: () => void) => {
      world.keyWatchers.add(onChange);
      return () => void world.keyWatchers.delete(onChange);
    },
    // A clip key's parts, as `@copypaste/crypto/clip-keys` makes them, fast (`fake-keys`): a slot's
    // key and its wrap open only one another, under the label they were made for.
    contentKey: async (root: Uint8Array<ArrayBuffer>) => fakeContentKey(root),
    linkSecretsKey: async (root: Uint8Array<ArrayBuffer>) => fakeLinkSecretsKey(root),
    writeProof: async (root: Uint8Array<ArrayBuffer>) => proofOfRoot(root),
    passphraseSlotKeys: async (passphrase: string, salt: string, iterations: number) => {
      if (world.deriveFails) throw new DOMException("Unrecognized name", "NotSupportedError");
      world.derivedWith.push(iterations);
      const key = fakePassphraseSlotKey(passphrase, salt, iterations);
      return { wrap: key, unwrap: key };
    },
    linkSlotKeys: async (secret: string, salt: string) => {
      const key = fakeLinkSlotKey(secret, salt);
      return { wrap: key, unwrap: key };
    },
    wrapRootSecret: async (wrap, root, label) => fakeWrapRoot(wrap, root, label),
    unwrapRootSecret: async (unwrap, wrapped, label) =>
      Uint8Array.from(fakeUnwrapRoot(unwrap, wrapped, label)),
    sealLinkSecret: async (secrets, secret, label) => fakeSealSecret(secrets, secret, label),
    openLinkSecret: async (secrets, sealed, label) => fakeOpenSecret(secrets, sealed, label),
    newEntryKeyPair: async () => fakeEntryKeyPair(),
    wrapEntryPrivateKey: async (content, pair, keyId) =>
      fakeWrapEntryPrivateKey(content, pair.privateKey, keyId),
    entryKeyMac: async (secret, publicKey, keyId) => fakeEntryKeyMac(secret, publicKey, keyId),
    isEntryKeyOfLink: async (secret, { publicKey, keyId, mac }) =>
      fakeEntryKeyMac(secret, publicKey, keyId) === mac,
    unwrapEntryPrivateKey: async (content, wrapped, keyId, publicKey) =>
      fakeUnwrapEntryPrivateKey(content, wrapped, keyId, publicKey),
    sealEntry: async (publicKey, text, keyId, secret) =>
      fakeSealEntry(publicKey, text, keyId, secret),
    openEntry: async (privateKey, publicKey, sealed, keyId, secret) =>
      fakeOpenEntry(privateKey, publicKey, sealed, keyId, secret),
    contentKeyBits: async (root: Uint8Array<ArrayBuffer>) => fakeContentKeyBits(root),
    readSlotKeys: async (secret: string) => {
      const key = fakeReadSlotKey(secret);
      return { wrap: key, unwrap: key };
    },
    wrapContentKey: async (wrap, bits, keyId) => fakeWrapContentKey(wrap, bits, keyId),
    unwrapContentKey: async (unwrap, wrapped, keyId) =>
      fakeUnwrapContentKey(unwrap, wrapped, keyId),
    wrapFileKey: async (content, fileKey, keyId) => fakeWrapFileKey(content, fileKey, keyId),
    unwrapFileKey: async (content, wrapped, keyId) =>
      Uint8Array.from(fakeUnwrapFileKey(content, wrapped, keyId)),
    fileCipherKey: async (fileKey: Uint8Array<ArrayBuffer>) =>
      fakeKeyFrom(`file:${toBase64(fileKey)}`),
    encryptText: async (key: CryptoKey, text: string, aad?: BufferSource) => {
      if (text.startsWith("slow")) await new Promise((r) => setTimeout(r, world.slowEncryptMs));
      const id = idOfKey.get(key);
      const sealed = id === undefined ? `enc:${text}` : `enc#${id}:${text}`;
      const boundTo = world.textBoundTo.get(sealed) ?? new Set();
      world.textBoundTo.set(sealed, boundTo.add(aadHash(aad)));
      return sealed;
    },
    // Like AES-GCM: the IV and tag add 28 bytes, here in front of the bytes as they were (a
    // file's, in front of each of its chunks).
    encryptBytes: async (key: CryptoKey, data: BufferSource, aad?: BufferSource) => {
      const view = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      // A Yjs update keeps the text it inserts as UTF-8.
      if (new TextDecoder().decode(bytes).includes("slow")) {
        await new Promise((r) => setTimeout(r, world.slowEncryptMs));
      }
      return fakeEncrypt(bytes, key, aad);
    },
    decryptBytes: async (key: CryptoKey, data: Uint8Array<ArrayBuffer>, aad?: BufferSource) => {
      // Like AES-GCM refusing bytes it didn't seal, or sealed under another key or item.
      if (!isFakeSealed(toBase64(data)) || !opens(key, data, aad)) {
        throw new DOMException("Unreadable", "OperationError");
      }
      const opened = data.slice(FAKE_SEAL_BYTES);
      const hold = world.decryptHold;
      if (hold && new TextDecoder().decode(opened).includes(hold.marker)) await hold.until;
      return opened.buffer;
    },
    decryptText: async (key: CryptoKey, payload: string, aad?: BufferSource) => {
      // Like AES-GCM refusing text it didn't seal, or sealed under another key or item. Tests
      // read it as "enc:<text>", so what it is bound to is kept beside it (`textOpensWith`).
      const sealed = SEALED_TEXT.exec(payload);
      const id = idOfKey.get(key);
      const under = sealed?.[1] === undefined ? null : Number(sealed[1]);
      const keyFits = id === undefined || under === null || id === under;
      if (!sealed || !keyFits || !textOpensWith(payload, aad)) {
        throw new DOMException("Unreadable", "OperationError");
      }
      return payload.slice(sealed[0].length);
    },
  };
}
