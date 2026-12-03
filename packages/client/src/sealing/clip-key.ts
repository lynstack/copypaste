import { KDF_ITERATIONS } from "@copypaste/core/limits";
import { toBase64 } from "@copypaste/crypto/base64";
import type * as ClipKeysModule from "@copypaste/crypto/clip-keys";
import type { SlotKeys } from "@copypaste/crypto/clip-keys";
import type * as EntryKeysModule from "@copypaste/crypto/entry-keys";
import type * as LinkKeyModule from "@copypaste/crypto/link-key";
import type { ClipFile, EntryKey, KeySlot } from "@copypaste/protocol/api";
import type { SealKey } from "./sealing.ts";

/**
 * What a clip key is made and opened with: `@copypaste/crypto/clip-keys`'s and
 * `@copypaste/crypto/entry-keys`', or a test's.
 */
export type KeyCipher = Pick<
  typeof ClipKeysModule,
  | "newRootSecret"
  | "newKeyId"
  | "contentKey"
  | "linkSecretsKey"
  | "writeProof"
  | "passphraseSlotKeys"
  | "linkSlotKeys"
  | "wrapRootSecret"
  | "unwrapRootSecret"
  | "sealLinkSecret"
  | "openLinkSecret"
  | "newFileKey"
  | "wrapFileKey"
  | "unwrapFileKey"
  | "fileCipherKey"
> &
  Pick<typeof EntryKeysModule, "newEntryKeyPair" | "wrapEntryPrivateKey"> &
  Pick<typeof LinkKeyModule, "newLinkSecret">;

/**
 * An encrypted clip's key as a device holds it once opened: its root secret, named by its key id,
 * the content key (`key`) the clip's items are sealed under, the key its links' secrets are sealed
 * under (`secrets`, `linkSecretsKey`), and the write proof each change to the clip sends. Held in
 * memory alone: the root secret leaves the device only wrapped in a slot.
 */
export type ClipKey = SealKey & {
  root: Uint8Array<ArrayBuffer>;
  secrets: CryptoKey;
  proof: string;
};

/**
 * How a device opens one slot of a clip: its kind, the slot's salt, and the slot's keys, made from
 * a passphrase or from a link's secret, which a link's opener keeps for the link it gives again.
 * `wrap` is null, and a link's `secret` too, where the device keeps only the key that opens the
 * slot (remembered on it): it can't seal a new root secret into the slot.
 */
export type SlotOpener = {
  salt: string;
  keys: { unwrap: CryptoKey; wrap: CryptoKey | null };
} & ({ kind: "passphrase" } | { kind: "link"; secret: string | null });

/** A clip key opened through one of its slots, and how that slot was opened. */
export type OpenedKey = { key: ClipKey; slotId: string; opener: SlotOpener };

/** A slot made for a clip key, as the server stores it, and how this device opens it. */
export type MadeSlot = { slot: KeySlot; opener: SlotOpener };

/**
 * A file's own cipher key, and that key wrapped under its clip's content key, which `keyId`
 * names.
 */
export type FileKey = { keyId: string; key: CryptoKey; wrapped: string };

const SALT_BYTES = 16;

/** The slot's label as its wrap is bound to it (`SlotLabel`). */
const labelOf = (slug: string, keyId: string, slot: Pick<KeySlot, "slotId" | "kind">) => ({
  slug,
  keyId,
  slotId: slot.slotId,
  kind: slot.kind,
});

/** A new random salt, 16 bytes of base64, as a slot holds it. */
const newSalt = () => toBase64(crypto.getRandomValues(new Uint8Array(SALT_BYTES)));

/**
 * How a device makes an encrypted clip's key, its slots and its files' keys, and opens them again,
 * with `cipher`. Every slot is bound to the clip's name (`slug`, as the server names the clip) and
 * key id, so a slot the server serves for another clip or key opens nothing.
 */
export function createClipKeys(cipher: KeyCipher) {
  /**
   * The clip key `root` makes, named `keyId`: its content key, its links' secrets key and its write
   * proof.
   */
  async function clipKeyOf(root: Uint8Array<ArrayBuffer>, keyId: string): Promise<ClipKey> {
    const [key, secrets, proof] = await Promise.all([
      cipher.contentKey(root),
      cipher.linkSecretsKey(root),
      cipher.writeProof(root),
    ]);
    return { key, keyId, root, secrets, proof };
  }

  /** A new clip key: a new root secret, named by a new key id. */
  const newClipKey = () => clipKeyOf(cipher.newRootSecret(), cipher.newKeyId());

  const opener = (salt: string, keys: SlotKeys) => ({ salt, keys });

  /**
   * A new passphrase slot of `clipKey` for the clip `slug`: its key made from `passphrase` by
   * PBKDF2 at `KDF_ITERATIONS` under a new salt, wrapping the clip key's root secret.
   */
  async function newPassphraseSlot(
    slug: string,
    clipKey: ClipKey,
    passphrase: string,
  ): Promise<MadeSlot> {
    const salt = newSalt();
    const keys = await cipher.passphraseSlotKeys(passphrase, salt, KDF_ITERATIONS);
    const made: SlotOpener = { kind: "passphrase", ...opener(salt, keys) };
    return { slot: await slotFor(slug, clipKey, made, crypto.randomUUID()), opener: made };
  }

  /**
   * A new link slot of `clipKey` for the clip `slug`: its key made from `secret` (a new one by
   * default) by HKDF under a new salt, and the secret sealed beside it under the links' secrets
   * key, so a device that opens the clip any way can give the link again.
   */
  async function newLinkSlot(
    slug: string,
    clipKey: ClipKey,
    secret: string = cipher.newLinkSecret(),
  ): Promise<MadeSlot> {
    const salt = newSalt();
    const keys = await cipher.linkSlotKeys(secret, salt);
    const made: SlotOpener = { kind: "link", secret, ...opener(salt, keys) };
    return { slot: await slotFor(slug, clipKey, made, crypto.randomUUID()), opener: made };
  }

  /**
   * The slot `slotId` that `opener` opens, wrapping `clipKey`'s root secret, for the clip `slug`:
   * a new slot, or one wrapped again under a new clip key, keeping its id and salt so a device
   * that holds its key opens the new clip key too. Throws when `opener` can't wrap.
   */
  async function slotFor(
    slug: string,
    clipKey: ClipKey,
    opener: SlotOpener,
    slotId: string,
  ): Promise<KeySlot> {
    const { wrap } = opener.keys;
    // A link's slot seals its secret beside it, which a key kept on the device knows not.
    const secret = opener.kind === "link" ? opener.secret : "";
    if (!wrap || secret === null)
      throw new Error("This slot's key opens it, but can't seal into it");
    const label = labelOf(slug, clipKey.keyId, { slotId, kind: opener.kind });
    const wrappedRoot = await cipher.wrapRootSecret(wrap, clipKey.root, label);
    const fields = { slotId, salt: opener.salt, wrappedRoot };
    if (opener.kind === "passphrase") {
      return { ...fields, kind: "passphrase", kdfIterations: KDF_ITERATIONS, sealedSecret: null };
    }
    const secretLabel = { keyId: clipKey.keyId, slotId };
    const sealedSecret = await cipher.sealLinkSecret(clipKey.secrets, secret, secretLabel);
    return { ...fields, kind: "link", kdfIterations: null, sealedSecret };
  }

  /**
   * The clip key in `slot` of the clip `slug` under `keyId`, opened with `opener`'s key; null when
   * that key doesn't open it (another passphrase or link, another slot, another clip or key).
   */
  async function openSlot(
    slug: string,
    keyId: string,
    slot: KeySlot,
    opener: SlotOpener,
  ): Promise<ClipKey | null> {
    // A slot's label names its kind: an opener of another kind is not its key, though it opens.
    if (slot.kind !== opener.kind) return null;
    try {
      const label = labelOf(slug, keyId, slot);
      const root = await cipher.unwrapRootSecret(opener.keys.unwrap, slot.wrappedRoot, label);
      return await clipKeyOf(root, keyId);
    } catch {
      return null;
    }
  }

  /**
   * The clip key of the clip `slug` under `keyId` that `passphrase` opens through its passphrase
   * slot among `slots`, with that slot's opener; null when it has none or the passphrase is wrong.
   * Slow, as PBKDF2 is meant to be: once per passphrase typed.
   */
  async function openWithPassphrase(
    slug: string,
    keyId: string,
    slots: readonly KeySlot[],
    passphrase: string,
  ): Promise<OpenedKey | null> {
    const slot = slots.find((s) => s.kind === "passphrase");
    if (slot?.kind !== "passphrase") return null;
    const keys = await cipher.passphraseSlotKeys(passphrase, slot.salt, slot.kdfIterations);
    const made: SlotOpener = { kind: "passphrase", salt: slot.salt, keys };
    const key = await openSlot(slug, keyId, slot, made);
    return key && { key, slotId: slot.slotId, opener: made };
  }

  /**
   * The clip key of the clip `slug` under `keyId` that a link's `secret` opens through one of
   * the link slots among `slots`, with that slot's opener; null when none opens with it.
   */
  async function openWithLinkSecret(
    slug: string,
    keyId: string,
    slots: readonly KeySlot[],
    secret: string,
  ): Promise<OpenedKey | null> {
    for (const slot of slots) {
      if (slot.kind !== "link") continue;
      const keys = await cipher.linkSlotKeys(secret, slot.salt);
      const made: SlotOpener = { kind: "link", secret, salt: slot.salt, keys };
      const key = await openSlot(slug, keyId, slot, made);
      if (key) return { key, slotId: slot.slotId, opener: made };
    }
    return null;
  }

  /**
   * The clip key of the clip `slug` under `keyId` that one of `openers` opens through its slot
   * among `slots` (a key this device remembers or this tab holds), with the slot and opener; null
   * when none does.
   */
  async function openWithOpeners(
    slug: string,
    keyId: string,
    slots: readonly KeySlot[],
    openers: readonly SlotOpener[],
  ): Promise<OpenedKey | null> {
    for (const made of openers) {
      const slot = slots.find((s) => s.kind === made.kind && s.salt === made.salt);
      const key = slot && (await openSlot(slug, keyId, slot, made));
      if (slot && key) return { key, slotId: slot.slotId, opener: made };
    }
    return null;
  }

  /**
   * A new entry key pair for a clip given `clipKey`, as a create or a rekey sends one with the
   * key: its private key wrapped by the content key, so whoever reads the clip opens what its
   * write-only links' holders send in.
   */
  async function newEntryKey(clipKey: SealKey): Promise<EntryKey> {
    const pair = await cipher.newEntryKeyPair();
    const wrappedPrivateKey = await cipher.wrapEntryPrivateKey(clipKey.key, pair, clipKey.keyId);
    return { publicKey: pair.publicKey, wrappedPrivateKey };
  }

  /** The secret of the link `slot` opens, sealed beside it under `clipKey`; null: none opens. */
  async function linkSecretOf(clipKey: ClipKey, slot: KeySlot): Promise<string | null> {
    if (slot.kind !== "link") return null;
    const label = { keyId: clipKey.keyId, slotId: slot.slotId };
    return cipher.openLinkSecret(clipKey.secrets, slot.sealedSecret, label).catch(() => null);
  }

  /** A new file's own key, and that key wrapped under `clipKey`'s content key, named by its id. */
  async function newFileKey(clipKey: ClipKey): Promise<FileKey> {
    const bytes = cipher.newFileKey();
    const [key, wrapped] = await Promise.all([
      cipher.fileCipherKey(bytes),
      cipher.wrapFileKey(clipKey.key, bytes, clipKey.keyId),
    ]);
    return { keyId: clipKey.keyId, key, wrapped };
  }

  /** The cipher key of `file`, unwrapped under `clipKey`. Throws under another clip key. */
  async function fileKeyOf(
    clipKey: SealKey,
    file: Pick<ClipFile, "wrappedKey">,
  ): Promise<CryptoKey> {
    if (file.wrappedKey === null) throw new Error("The file has no key of its own");
    const bytes = await cipher.unwrapFileKey(clipKey.key, file.wrappedKey, clipKey.keyId);
    return cipher.fileCipherKey(bytes);
  }

  /**
   * `file`'s own key, wrapped under `from` (the clip key it is wrapped under now), wrapped again
   * under `to`: what a new clip key sends for each live file. Throws under another clip key.
   */
  async function rewrapFileKey(
    from: SealKey,
    to: SealKey,
    file: Pick<ClipFile, "wrappedKey">,
  ): Promise<string> {
    if (file.wrappedKey === null) throw new Error("The file has no key of its own");
    const bytes = await cipher.unwrapFileKey(from.key, file.wrappedKey, from.keyId);
    return cipher.wrapFileKey(to.key, bytes, to.keyId);
  }

  return {
    clipKeyOf,
    newClipKey,
    newPassphraseSlot,
    newLinkSlot,
    slotFor,
    openSlot,
    openWithPassphrase,
    openWithLinkSecret,
    openWithOpeners,
    linkSecretOf,
    newEntryKey,
    newFileKey,
    fileKeyOf,
    rewrapFileKey,
  };
}

/** What `createClipKeys` makes. */
export type ClipKeys = ReturnType<typeof createClipKeys>;
