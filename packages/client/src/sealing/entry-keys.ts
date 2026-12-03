import { type HeldLink, linkFitsEncryption } from "@copypaste/core/clip-link";
import type * as EntryKeysModule from "@copypaste/crypto/entry-keys";
import type {
  ClipEntriesResponse,
  ClipEntry,
  ClipInbox,
  SendEntryRequest,
} from "@copypaste/protocol/api";
import type { SealKey } from "./sealing.ts";

/**
 * What an entry is sealed and opened with: `@copypaste/crypto/entry-keys`', or a test's.
 */
export type EntryCipher = Pick<
  typeof EntryKeysModule,
  "sealEntry" | "openEntry" | "unwrapEntryPrivateKey" | "isEntryKeyOfLink"
>;

/**
 * What a write-only link's holder was handed is not what its link was given for: an entry public
 * key its giver never made the link's code of, or a clip not encrypted as the link says its own
 * is. Sending by it could let whoever put it there read what is sent.
 */
export class EntryKeyUnknown extends Error {
  override name = "EntryKeyUnknown";
  constructor() {
    super("The clip's entry key is not the one this link was given for");
  }
}

/** Seals a text into the body that sends it into the clip it was made for (`sealerOf`). */
type EntrySealer = (text: string) => Promise<SendEntryRequest>;

/** Opens one of a clip's entries to its text; null for one that doesn't open. */
export type EntryOpener = (entry: ClipEntry) => Promise<string | null>;

/**
 * How a write-only link's holder seals what it sends into a clip, and how a device holding the
 * clip's key opens it again, with `cipher`.
 */
export function createEntryKeys(cipher: EntryCipher) {
  /**
   * What seals a text for the clip whose inbox the holder of the write-only link `link` was
   * handed (`GET /api/clip/by-link/inbox`), into the body that sends it: as written for an
   * unencrypted clip; sealed to an encrypted clip's entry public key, with the link's secret, once
   * the link's own code fits that key and the clip key's id. Throws `EntryKeyUnknown` when it
   * doesn't, when an encrypted clip names no key or code, or when the clip isn't encrypted as the
   * link says (`linkFitsEncryption`): nothing is sealed to a key the link's giver never named,
   * and nothing meant for an encrypted clip is sent as written.
   */
  async function sealerOf(link: HeldLink, inbox: ClipInbox): Promise<EntrySealer> {
    const { secret } = link;
    const { keyId, entryPublicKey: publicKey, entryKeyMac: mac } = inbox;
    if (!linkFitsEncryption(link, keyId)) throw new EntryKeyUnknown();
    if (keyId === null) return async (text) => ({ keyId: null, entry: text });
    if (publicKey === null || mac === null) throw new EntryKeyUnknown();
    if (!(await cipher.isEntryKeyOfLink(secret, { publicKey, keyId, mac }))) {
      throw new EntryKeyUnknown();
    }
    return async (text) => ({
      keyId,
      entry: await cipher.sealEntry(publicKey, text, keyId, secret),
    });
  }

  /** The body that sends `text` by `link` into the clip whose inbox is `inbox` (`sealerOf`). */
  const entryFor = async (link: HeldLink, inbox: ClipInbox, text: string) =>
    (await sealerOf(link, inbox))(text);

  /**
   * What opens the entries of a clip under `clipKey` (null: an unencrypted clip), as
   * `GET /api/clip/entries` lists them with `entryKey`: an unencrypted clip's entry, sent as
   * written, is its own text; an encrypted clip's opens with its entry private key, unwrapped
   * once under `clipKey`, and the secret of one of `senders`, the links the clip holds whose
   * holders send into it (`LinkKeys.sendersOf`). Null for one that doesn't open, as the cipher
   * decides: an entry or a private key bound to another clip key's id; one no link among
   * `senders` sent, as one sealed by a server, which holds the public key and no link's secret,
   * or by the holder of a link since turned off; whatever else a sender sent, which may be
   * anything; and one sent as written into an encrypted clip, which no holder of its link sends.
   */
  function openerOf(
    clipKey: SealKey | null,
    entryKey: ClipEntriesResponse["entryKey"],
    senders: readonly string[],
  ): EntryOpener {
    let unwrapped: Promise<CryptoKey | null> | null = null;
    const privateKey = () => {
      if (!clipKey || !entryKey) return Promise.resolve(null);
      unwrapped ??= cipher
        .unwrapEntryPrivateKey(
          clipKey.key,
          entryKey.wrappedPrivateKey,
          entryKey.keyId,
          entryKey.publicKey,
        )
        .catch(() => null);
      return unwrapped;
    };
    return async (entry) => {
      if (entry.keyId === null) return clipKey === null ? entry.entry : null;
      const opens = await privateKey();
      if (!opens || !entryKey) return null;
      for (const secret of senders) {
        const text = await cipher
          .openEntry(opens, entryKey.publicKey, entry.entry, entry.keyId, secret)
          .catch(() => null);
        if (text !== null) return text;
      }
      return null;
    };
  }

  /**
   * The entry public key of the clip under `clipKey`, as `GET /api/clip/entries` gives it
   * (`entryKey`), once it is proved the key's holder's own: its private key, wrapped beside it,
   * unwraps under the clip's content key. What a write-only link's code is made of: never a key
   * the server names alone. Throws `EntryKeyUnknown` for none, another clip key's, or one that
   * doesn't unwrap.
   */
  async function ownPublicKey(
    clipKey: SealKey,
    entryKey: ClipEntriesResponse["entryKey"],
  ): Promise<string> {
    if (entryKey?.keyId !== clipKey.keyId) throw new EntryKeyUnknown();
    const { wrappedPrivateKey, keyId, publicKey } = entryKey;
    await cipher
      .unwrapEntryPrivateKey(clipKey.key, wrappedPrivateKey, keyId, publicKey)
      .catch(() => {
        throw new EntryKeyUnknown();
      });
    return publicKey;
  }

  return { sealerOf, entryFor, openerOf, ownPublicKey };
}

/** What `createEntryKeys` makes. */
export type EntryKeys = ReturnType<typeof createEntryKeys>;
