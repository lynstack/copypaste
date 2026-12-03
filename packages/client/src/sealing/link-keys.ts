import { READING_LINK_KINDS, SENDING_LINK_KINDS } from "@copypaste/core/access";
import { type HeldLink, linkFitsEncryption } from "@copypaste/core/clip-link";
import type * as ClipKeysModule from "@copypaste/crypto/clip-keys";
import type * as EntryKeysModule from "@copypaste/crypto/entry-keys";
import type * as LinkKeyModule from "@copypaste/crypto/link-key";
import type { ClipLink, LinkedClip, NewClipLink } from "@copypaste/protocol/api";
import type { ClipKey } from "./clip-key.ts";
import type { SealKey } from "./sealing.ts";

/**
 * What a read-only or write-only link is made and opened with: `@copypaste/crypto/clip-keys`'s,
 * or a test's.
 */
export type LinkKeyCipher = Pick<
  typeof ClipKeysModule,
  | "linkAuthToken"
  | "contentKeyBits"
  | "readSlotKeys"
  | "wrapContentKey"
  | "unwrapContentKey"
  | "sealLinkSecret"
  | "openLinkSecret"
> &
  Pick<typeof EntryKeysModule, "entryKeyMac"> &
  Pick<typeof LinkKeyModule, "newLinkSecret">;

/**
 * The encrypted clip a link is given for: its key, and, for a link whose holder sends into the
 * clip, its entry public key as the device giving the link made it (`newEntryKey`) or proved it
 * its key's own (`EntryKeys.ownPublicKey`), never as a response alone names it; null where no
 * such link is given.
 */
export type LinkedKey = { clipKey: ClipKey; entryPublicKey: string | null };

/**
 * What a link of `clip` is given under, as `newLink` takes it: null for an unencrypted clip, else
 * its key `clipKey` and `entryPublicKey`, its entry public key as `LinkedKey` requires it (null:
 * for a link whose holder sends nothing). Throws for an encrypted clip whose key isn't held.
 */
export function linkedKeyOf(
  clipKey: ClipKey | null,
  clip: { keyId: string | null },
  entryPublicKey: string | null,
): LinkedKey | null {
  if (clip.keyId === null) return null;
  if (clipKey?.keyId !== clip.keyId) {
    throw new Error("An encrypted clip's link is given under its key");
  }
  return { clipKey, entryPublicKey };
}

/** A new link: what its holder's link carries (`HeldLink`), and the link the clip keeps. */
export type GivenLink = HeldLink & { link: NewClipLink };

/**
 * How a device gives a read-only or write-only link of a clip and reads one, with `cipher`. A
 * link's secret makes the token its holder sends in place of the clip's name and, on an encrypted
 * clip, the secret of a link whose holder reads the text (`READING_LINK_KINDS`) makes the key of
 * its read slot, which wraps the content key alone: its holder reads the clip, never writes it;
 * the secret of a link whose holder sends into the clip (`SENDING_LINK_KINDS`) makes its code of
 * the clip's entry public key, so its holder seals only to the key its giver named.
 */
export function createLinkKeys(cipher: LinkKeyCipher) {
  /**
   * A new link of `kind` of the clip under `under` (null: an unencrypted clip): its secret as
   * written on an unencrypted clip; on an encrypted one sealed by the links' secrets key, beside a
   * read slot wrapping the content key under a key the secret makes when its holder reads the
   * text, and its code of the entry public key when its holder sends into the clip (throws for
   * such a link given without that key).
   */
  async function newLink(kind: ClipLink["kind"], under: LinkedKey | null): Promise<GivenLink> {
    const secret = cipher.newLinkSecret();
    const linkId = crypto.randomUUID();
    const token = await cipher.linkAuthToken(secret);
    const given = { linkId, kind, token, readSlot: null, entryKeyMac: null };
    if (!under) return { secret, encrypted: false, link: { ...given, secret } };
    const { clipKey, entryPublicKey } = under;
    const label = { keyId: clipKey.keyId, linkId, kind };
    const sealed = await cipher.sealLinkSecret(clipKey.secrets, secret, label);
    const sends = SENDING_LINK_KINDS.includes(kind);
    if (sends && entryPublicKey === null) {
      throw new Error("A link its holder sends by is given with the clip's entry public key");
    }
    const [readSlot, entryKeyMac] = await Promise.all([
      READING_LINK_KINDS.includes(kind) ? readSlotOf(secret, clipKey) : null,
      sends && entryPublicKey !== null
        ? cipher.entryKeyMac(secret, entryPublicKey, clipKey.keyId)
        : null,
    ]);
    return { secret, encrypted: true, link: { ...given, secret: sealed, readSlot, entryKeyMac } };
  }

  /** The read slot of the link `secret`: `clipKey`'s content key wrapped under a key it makes. */
  async function readSlotOf(secret: string, clipKey: ClipKey): Promise<string> {
    const [slot, bits] = await Promise.all([
      cipher.readSlotKeys(secret),
      cipher.contentKeyBits(clipKey.root),
    ]);
    return cipher.wrapContentKey(slot.wrap, bits, clipKey.keyId);
  }

  /**
   * What the holder's link of `link` carries, from the link as the clip under `clipKey` (null: an
   * unencrypted clip) keeps it: its secret as written on an unencrypted clip, opened under
   * `clipKey`'s links' secrets key on an encrypted one, which a holder of the root secret alone
   * has, and that its clip is encrypted. Null for a link kept another way than the clip's: under
   * another clip key, or none held; as written beside a clip key, where a server could have chosen
   * the secret, and the link would say its clip isn't encrypted; or one whose secret doesn't open.
   */
  async function heldLinkOf(
    clipKey: ClipKey | null,
    link: Pick<ClipLink, "linkId" | "kind" | "secret" | "keyId">,
  ): Promise<HeldLink | null> {
    if (link.keyId !== (clipKey?.keyId ?? null)) return null;
    if (clipKey === null || link.keyId === null) return { secret: link.secret, encrypted: false };
    const label = { keyId: link.keyId, linkId: link.linkId, kind: link.kind };
    const secret = await cipher
      .openLinkSecret(clipKey.secrets, link.secret, label)
      .catch(() => null);
    return secret === null ? null : { secret, encrypted: true };
  }

  /**
   * The secrets of the links among `links`, as the server lists them, whose holders send into
   * the encrypted clip under `clipKey` (`SENDING_LINK_KINDS`): those kept under that key, whose
   * sealed secret opens under it (`heldLinkOf`). What an entry of the clip is opened with
   * (`EntryKeys.openerOf`). Never one listed as written (`keyId` null) or under another key, whose
   * secret a server could have chosen itself; none for an unencrypted clip (`clipKey` null), whose
   * entries are taken as written.
   */
  async function sendersOf(
    clipKey: ClipKey | null,
    links: readonly Pick<ClipLink, "linkId" | "kind" | "secret" | "keyId">[],
  ): Promise<string[]> {
    if (clipKey === null) return [];
    const sending = links.filter(
      (link) => SENDING_LINK_KINDS.includes(link.kind) && link.keyId === clipKey.keyId,
    );
    const held = await Promise.all(sending.map((link) => heldLinkOf(clipKey, link)));
    return held.flatMap((link) => (link === null ? [] : [link.secret]));
  }

  /** The link `secret` makes, of `kind`, as its holder names it to the API (`HolderLink`). */
  async function holderLinkOf(kind: ClipLink["kind"], secret: string) {
    return { kind, token: await cipher.linkAuthToken(secret) };
  }

  /**
   * The key the read-only link `link` reads the encrypted `clip` under: the content key its read
   * slot wraps, named by the clip's key id. Null for an unencrypted clip. Throws when the clip
   * isn't encrypted as the link says (`linkFitsEncryption`: nothing a server hands over as written
   * is read as an encrypted clip's text), when an encrypted clip names no read slot, or when its
   * slot doesn't open with the link's secret or wasn't wrapped for its key.
   */
  async function readKeyOf(
    link: HeldLink,
    clip: Pick<LinkedClip, "keyId" | "readSlot">,
  ): Promise<SealKey | null> {
    const { secret } = link;
    if (!linkFitsEncryption(link, clip.keyId)) {
      throw new Error("The clip isn't encrypted as its link says");
    }
    if (clip.keyId === null) return null;
    if (clip.readSlot === null) throw new Error("An encrypted clip's link has no read slot");
    const { unwrap } = await cipher.readSlotKeys(secret);
    const key = await cipher.unwrapContentKey(unwrap, clip.readSlot, clip.keyId);
    return { key, keyId: clip.keyId };
  }

  return { newLink, heldLinkOf, sendersOf, holderLinkOf, readKeyOf };
}

/** What `createLinkKeys` makes. */
export type LinkKeys = ReturnType<typeof createLinkKeys>;
