import { type ClipKeyLock, lockOfHeld } from "#/entities/clip";
import type { ClipPayload } from "#/shared/api";
import type { HeldKey } from "#/shared/crypto";
import {
  clipInTab,
  type ClipInTab,
  type CommittedEncryption,
  type TabEncryption,
} from "./clip-in-tab";
import { compareClipVersions } from "../../lib/clip-order";
import type { StoredAs } from "../text/rescued";
import { sealCopy } from "../text/sealed-copy";

/** A clip by its identity, version and key, as the page shows it (`ClipState.clipAsShown`). */
export type ClipShown = Pick<ClipPayload, "createdAt" | "version" | "encrypted" | "keyId">;

/** The session's key and clip, as `ClipState` holds them. */
type KeyHolder = {
  readonly key: CryptoKey | null;
  readonly keyId: string | null;
  /** The key with its key id and what it was made from; null when the session holds none. */
  readonly heldKey: HeldKey | null;
  readonly clipAsShown: ClipShown | null;
  /** Whether the page shows the clip's text, by its phase (`SHOWS_TEXT`). */
  readonly textShown: boolean;
  setKey(held: HeldKey | null): void;
  /** Calls `listener` after each change of the session's state, until the returned cleanup. */
  subscribe(listener: () => void): () => void;
};

/**
 * Why text or file bytes sealed under a key may not leave for the clip now: it is encrypted under
 * another key id, or unencrypted while they are sealed ("changed"); the page doesn't show its text,
 * so what it is under is unknown, as for a clip sealed for this reader ("unshown"); or they are
 * plaintext while the tab turns encryption on, until the server responds, or before this session
 * takes the key the tab gave the clip ("pending").
 */
export type KeptBack = "changed" | "unshown" | "pending";

/** Whether `clip` (null: none shown yet) is shown as before `committed`, or an older clip. */
function shownBefore(clip: ClipShown | null, { createdAt, version }: CommittedEncryption) {
  if (!clip) return true;
  // Committed on a name with no clip yet: any clip shown was made since.
  if (createdAt === null) return false;
  const order = compareClipVersions(clip, { createdAt, version });
  return order === "older" || order === "same";
}

/**
 * The encryption changes the tab's sessions are making to the clip, and what they let this
 * session store or send, as plaintext or under which key.
 */
export class EncryptionChanges {
  private readonly tab: ClipInTab;

  constructor(
    private readonly holder: KeyHolder,
    slug: string,
  ) {
    this.tab = clipInTab(slug);
  }

  /**
   * Whether a change turning encryption on is in flight in the tab, this session's or not, until
   * the server responds to it.
   */
  get turningOn() {
    return this.tab.turningEncryptionOn;
  }

  /**
   * How rescued text is kept in the tab's storage (`StoredAs`): as plaintext if `typedInPlain`,
   * while no other session in this tab encrypted the clip since; else sealed under `draftKey`, or
   * not at all without one.
   */
  storedAs(words: string, typedInPlain: boolean): StoredAs {
    if (typedInPlain && !this.untakenTabEncryption) return "plain";
    const { draftKey } = this;
    return draftKey && sealCopy(draftKey.key, draftKey.lock, words);
  }

  /**
   * The key another session in this tab encrypted the clip under, while this one holds none and
   * shows the clip as it was before: until it takes the key, text held here is kept only
   * sealed under it. Null otherwise.
   */
  get untakenTabEncryption(): TabEncryption | null {
    const last = this.tab.lastEncryption;
    const { key, clipAsShown: clip } = this.holder;
    return last && !key && shownBefore(clip, last.committed) ? last : null;
  }

  /**
   * Whether text typed now is typed as plaintext: no key, on an unencrypted clip that no other
   * session in this tab has encrypted since. Text rescued while this tab turns encryption on
   * counts, and is kept sealed once the turn-on commits (`WordRescue.sealEarlier`).
   */
  get typedInPlain() {
    const { key, clipAsShown: clip } = this.holder;
    return !key && !clip?.encrypted && !this.untakenTabEncryption;
  }

  /**
   * Whether plaintext may reach the tab's storage: not while the tab turns encryption on, unless
   * a request of it is being retried, so text typed meanwhile isn't lost while it is
   * (kept as typed, and sealed once it commits); nor once another session in this tab encrypted
   * the clip, until this one takes its key (`draftKey`).
   */
  get plainWordsStorable() {
    return (!this.turningOn || this.tab.newKeyRetried) && !this.untakenTabEncryption;
  }

  /**
   * Whether text typed now may reach storage: never an encrypted clip's plaintext, nor a clip's
   * while encryption is being turned on, unless a request of that turn-on is being retried
   * (`plainWordsStorable`).
   */
  get wordsStorable() {
    return this.typedInPlain && this.plainWordsStorable;
  }

  /**
   * Why text or file bytes sealed under `key`, whose key id is `keyId` (both null: plaintext),
   * may not leave this tab for the clip, to the server or the channel, now; null when they may.
   * Text saves, appends, the broadcast and uploads all ask.
   */
  keptBack(key: CryptoKey | null, keyId: string | null): KeptBack | null {
    const { clipAsShown: clip } = this.holder;
    if (clip && (clip.encrypted !== !!key || (key && clip.keyId !== keyId))) return "changed";
    if (!this.holder.textShown) return "unshown";
    return key || this.plainMayLeaveNow ? null : "pending";
  }

  private get plainMayLeaveNow() {
    return !this.turningOn && !this.untakenTabEncryption;
  }

  /**
   * The key that text kept for a discarded tab is sealed under, with its lock (`ClipKeyLock`: its
   * id and slots) as a draft names it: the session's, else one another session in this tab
   * encrypted the clip under that this one hasn't taken yet. Null: none, so text is kept as
   * plaintext or not at all.
   */
  get draftKey(): { key: CryptoKey; lock: ClipKeyLock } | null {
    const held = this.holder.heldKey ?? this.untakenTabEncryption?.committed.held;
    return held ? { key: held.key, lock: lockOfHeld(held) } : null;
  }

  /**
   * Resolves once plaintext may leave this session: the tab's news (encryption turned on,
   * a turn-on's response, its key forgotten) and this session's own (the key taken, the clip loaded
   * again) both tell.
   */
  untilPlainMayLeave(): Promise<void> {
    if (this.plainMayLeaveNow) return Promise.resolve();
    return new Promise((resolve) => {
      const check = () => {
        if (!this.plainMayLeaveNow) return;
        stopTab();
        stopSession();
        resolve();
      };
      const stopTab = this.tab.join({ encryptedHere: check, changed: check });
      const stopSession = this.holder.subscribe(check);
    });
  }

  /**
   * Runs `work`, which turns encryption on and resolves once the server responded: from its
   * start, no plaintext leaves any session of the clip in the tab. The tab holds the key it
   * commits under, told by `committedUnder` or, once `work` ends, the key this session holds.
   */
  whileEncrypting<T>(work: () => Promise<T>): Promise<T> {
    return this.tab.whileEncrypting(async () => {
      const result = await work();
      const held = this.holder.heldKey;
      if (held && this.tab.lastEncryption?.key !== held.key) this.committedUnder(held);
      return result;
    });
  }

  /**
   * This session's change of encryption committed under `held`, on the clip as this session
   * shows it: the tab holds the key from then on, before a load that may find the clip changed
   * since. Null (encryption turned off) changes nothing.
   */
  committedUnder(held: HeldKey | null) {
    if (!held) return;
    const { clipAsShown: clip } = this.holder;
    const at = { createdAt: clip?.createdAt ?? null, version: clip?.version ?? 0 };
    this.tab.encryptedHere(held.key, { held, ...at });
  }
}
