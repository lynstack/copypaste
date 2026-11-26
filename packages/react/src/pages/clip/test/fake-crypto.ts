import { KDF_ITERATIONS } from "#/shared/config";
import type * as SharedCrypto from "#/shared/crypto";
import { fromBase64, toBase64 } from "#/shared/lib";
import { clipFixture, LINK_SECRET, PASSPHRASE_SOURCE, world } from "./fake-world";

/**
 * What fakeCrypto's `encryptBytes` puts in front of the bytes, as AES-GCM's IV and tag would:
 * 28 bytes no Yjs encoding starts with, so sealed bytes can be told from plain ones. The first
 * four mark them; the rest name the fake key that sealed them, or no key (all marks).
 */
const FAKE_SEAL_BYTES = 28;
const FAKE_SEAL_MARK = 0xff;
const FAKE_MARK_BYTES = 4;
const KEY_NAMED = 0x00;

/** Fake keys by what they were derived from, numbered so a seal can name its key. */
const keyIds = new Map<string, number>();
const idOfKey = new WeakMap<CryptoKey, number>();

/**
 * A fake key derived from `passphrase` for `salt`: the same inputs give the same key, as PBKDF2
 * does, and bytes it seals open under no other fake key.
 */
export function fakeKey(passphrase: string, salt: string, iterations = KDF_ITERATIONS): CryptoKey {
  const derivedFrom = `${iterations}:${salt}:${passphrase}`;
  const id = keyIds.get(derivedFrom) ?? keyIds.size + 1;
  keyIds.set(derivedFrom, id);
  const key = { type: "secret", algorithm: { name: "AES-GCM" } } as CryptoKey;
  idOfKey.set(key, id);
  return key;
}

/**
 * The fake key a secret link's `secret` makes for `salt`, as `importLinkKey` does: the same
 * inputs give the same key, which no passphrase's key is.
 */
export const fakeLinkKey = (secret: string, salt: string) => fakeKey(`link:${secret}`, salt, 0);

/** A clip under the key `secret` makes for `salt`, its text "hello" sealed under that key alone. */
export function linkClip(secret = LINK_SECRET, salt = "saltsaltsaltsalt") {
  const id = idOfKey.get(fakeLinkKey(secret, salt));
  return clipFixture({
    encrypted: true,
    salt,
    keyKind: "link",
    kdfIterations: null,
    content: `enc#${id}:hello`,
  });
}

/** The fake key `bytes` name as sealing them; null for bytes sealed under no named key. */
function sealedUnder(bytes: Uint8Array) {
  if (bytes[FAKE_MARK_BYTES] !== KEY_NAMED) return null;
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(FAKE_MARK_BYTES + 1);
}

function fakeEncrypt(bytes: Uint8Array, key?: CryptoKey) {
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
  sealed.set(bytes, FAKE_SEAL_BYTES);
  return sealed;
}

/**
 * Whether `key` opens `sealed`: a key a test made itself, with no name, and bytes a test sealed
 * itself, under none, stand for the clip's key, whichever it is.
 */
function opens(key: CryptoKey, sealed: Uint8Array) {
  const id = idOfKey.get(key);
  const under = sealedUnder(sealed);
  return id === undefined || under === null || id === under;
}

/** Whether base64 bytes were sealed under fakeCrypto, whatever a message says of them. */
export function isFakeSealed(sealed: string) {
  const bytes = fromBase64(sealed);
  return (
    bytes.length >= FAKE_SEAL_BYTES &&
    bytes.subarray(0, FAKE_MARK_BYTES).every((b) => b === FAKE_SEAL_MARK)
  );
}

/** Bytes sealed as the tab seals them under fakeCrypto: base64, behind 28 bytes if encrypted. */
export function fakeSeal(bytes: Uint8Array, encrypted: boolean) {
  return toBase64(encrypted ? fakeEncrypt(bytes) : bytes);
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

/** Hands every tab the fake clip's key, as creating the clip does the tab it was made in. */
export function handOverKey(salt = "saltsaltsaltsalt", passphrase = HANDED_PASSPHRASE) {
  const key = fakeKey(passphrase, salt);
  world.handedOver = { key, salt, source: PASSPHRASE_SOURCE, createdAt: null, keptAt: Date.now() };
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
      if (world.storedKeys.get(slug)?.salt === salt) world.storedKeys.delete(slug);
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
    importLinkKey: async (secret: string, salt: string) => fakeLinkKey(secret, salt),
    deriveKey: async (passphrase: string, salt: string, iterations: number) => {
      if (world.deriveFails) throw new DOMException("Unrecognized name", "NotSupportedError");
      world.derivedWith.push(iterations);
      return fakeKey(passphrase, salt, iterations);
    },
    encryptText: async (key: CryptoKey, text: string) => {
      if (text.startsWith("slow")) await new Promise((r) => setTimeout(r, world.slowEncryptMs));
      const id = idOfKey.get(key);
      return id === undefined ? `enc:${text}` : `enc#${id}:${text}`;
    },
    // Like AES-GCM: the IV and tag add 28 bytes, here in front of the bytes as they were.
    encryptBytes: async (key: CryptoKey, data: BufferSource) => {
      const view = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      // A Yjs update keeps the text it inserts as UTF-8.
      if (new TextDecoder().decode(bytes).includes("slow")) {
        await new Promise((r) => setTimeout(r, world.slowEncryptMs));
      }
      return fakeEncrypt(bytes, key);
    },
    decryptBytes: async (key: CryptoKey, data: Uint8Array<ArrayBuffer>) => {
      // Like AES-GCM refusing bytes it didn't seal, or sealed under another key.
      if (!isFakeSealed(toBase64(data)) || !opens(key, data)) {
        throw new DOMException("Unreadable", "OperationError");
      }
      const opened = data.slice(FAKE_SEAL_BYTES);
      const hold = world.decryptHold;
      if (hold && new TextDecoder().decode(opened).includes(hold.marker)) await hold.until;
      return opened.buffer;
    },
    decryptText: async (key: CryptoKey, payload: string) => {
      // Like AES-GCM refusing text it didn't seal, or sealed under another key.
      const sealed = SEALED_TEXT.exec(payload);
      const id = idOfKey.get(key);
      const under = sealed?.[1] === undefined ? null : Number(sealed[1]);
      if (!sealed || (id !== undefined && under !== null && id !== under)) {
        throw new DOMException("Unreadable", "OperationError");
      }
      return payload.slice(sealed[0].length);
    },
  };
}
