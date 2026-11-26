import type { KeyLock } from "#/entities/clip";
import type { ClipPayload } from "#/shared/api";
import { lockOf, type SourcedKey } from "#/shared/crypto";
import {
  clipInTab,
  type ClipInTab,
  type LandedEncryption,
  type TabEncryption,
} from "./clip-in-tab";
import { compareClipVersions } from "../../lib/clip-order";
import type { StoredAs } from "../text/rescued";
import { sealCopy } from "../text/sealed-copy";

type ClipShown = Pick<ClipPayload, "createdAt" | "version" | "encrypted" | "salt">;

/** The session's key and clip, as `ClipState` holds them. */
type KeyHolder = {
  readonly key: CryptoKey | null;
  readonly salt: string | null;
  /** The key with its salt and what it was made from; null when the session holds none. */
  readonly sourcedKey: SourcedKey | null;
  readonly clip: ClipShown | null;
  /** Whether the page shows the clip's text, by its phase (`SHOWS_TEXT`). */
  readonly textShown: boolean;
  setKey(held: SourcedKey | null): void;
  /** Calls `listener` after each change of the session's state, until the returned cleanup. */
  subscribe(listener: () => void): () => void;
};

/**
 * Why words or bytes sealed under a key may not leave for the clip now: it is encrypted under
 * another salt, or plain while they are sealed ("changed"); the page no longer shows its text, so
 * what it is under is unknown, as for a clip sealed for this reader ("unshown"); or they are in
 * plain while the tab turns encryption on, until the server answers it, or before this session
 * takes the key the tab gave the clip ("pending").
 */
export type KeptBack = "changed" | "unshown" | "pending";

/** Whether `clip` (null: none shown yet) is shown as it was before `landed`, or an older clip. */
function shownBefore(clip: ClipShown | null, { createdAt, version }: LandedEncryption) {
  if (!clip) return true;
  // Landed on a name with no clip yet: any clip shown was made since.
  if (createdAt === null) return false;
  const order = compareClipVersions(clip, { createdAt, version });
  return order === "older" || order === "same";
}

/**
 * The encryption changes the sessions of the tab are making to the clip, and what they let this
 * session store or send, in plain or under which key.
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
   * Whether a change turning encryption on is under way in the tab, this session's or not, until
   * the server answers it.
   */
  get turningOn() {
    return this.tab.turningEncryptionOn;
  }

  /**
   * How words given up are kept in the tab's storage (`StoredAs`): in plain if `typedInPlain`,
   * while no other session of the tab encrypted the clip since; else sealed under `draftKey`, or
   * not at all without one.
   */
  storedAs(words: string, typedInPlain: boolean): StoredAs {
    if (typedInPlain && !this.untakenTabEncryption) return "plain";
    const { draftKey } = this;
    return draftKey && sealCopy(draftKey.key, draftKey.lock, words);
  }

  /**
   * The key another session of the tab encrypted the clip under, while this one holds none and
   * shows the clip as it was before: until it takes the key, words held here are kept only
   * sealed under it. Null otherwise.
   */
  get untakenTabEncryption(): TabEncryption | null {
    const last = this.tab.lastEncryption;
    const { key, clip } = this.holder;
    return last && !key && shownBefore(clip, last.landed) ? last : null;
  }

  /**
   * Whether words typed now are typed in plain: no key, on a plain clip that no other session of
   * the tab has encrypted since. Words given up while this tab turns encryption on count, and are
   * kept sealed once its key lands.
   */
  get typedInPlain() {
    const { key, clip } = this.holder;
    return !key && !clip?.encrypted && !this.untakenTabEncryption;
  }

  /**
   * Whether words in plain may reach the tab's storage: not while the tab turns encryption on,
   * unless a copy of it lost its answer, so words typed meanwhile aren't lost while it goes again
   * (kept as typed, and sealed once it lands); nor once another session of the tab encrypted the
   * clip, until this one takes its key (`draftKey`).
   */
  get plainWordsStorable() {
    return (!this.turningOn || this.tab.turnOnAnswerLost) && !this.untakenTabEncryption;
  }

  /**
   * Whether words typed now may reach storage: never an encrypted clip's plaintext, nor a clip's
   * while encryption is being turned on, unless that turn-on lost its answer
   * (`plainWordsStorable`).
   */
  get wordsStorable() {
    return this.typedInPlain && this.plainWordsStorable;
  }

  /**
   * Why words or bytes sealed under `key`, whose salt is `salt` (both null: in plain), may not
   * leave this tab for the clip, to the server or the channel, now; null when they may. Text
   * saves, appends, the broadcast and uploads all ask.
   */
  keptBack(key: CryptoKey | null, salt: string | null): KeptBack | null {
    const { clip } = this.holder;
    if (clip && (clip.encrypted !== !!key || (key && clip.salt !== salt))) return "changed";
    if (!this.holder.textShown) return "unshown";
    return key || this.plainMayLeaveNow ? null : "pending";
  }

  private get plainMayLeaveNow() {
    return !this.turningOn && !this.untakenTabEncryption;
  }

  /**
   * The key words kept for a discarded tab are sealed under, with its lock (`KeyLock`) as a draft
   * names it: the session's, else one another session of the tab encrypted the clip under that
   * this one hasn't taken yet. Null: none, so words are kept in plain or not at all.
   */
  get draftKey(): { key: CryptoKey; lock: KeyLock } | null {
    const held = this.holder.sourcedKey;
    if (held) return { key: held.key, lock: lockOf(held.salt, held.source) };
    const tab = this.untakenTabEncryption;
    if (!tab) return null;
    const { salt, source } = tab.landed;
    return { key: tab.key, lock: lockOf(salt, source) };
  }

  /**
   * Resolves once words may leave this session in plain: the tab's news (encryption turned on,
   * a turn on answered, its key forgotten) and this session's own (the key taken, the clip loaded
   * again) both tell.
   */
  plainMayLeave(): Promise<void> {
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
   * Runs `work`, which turns encryption on and resolves once the server answered it: from its
   * start, no word leaves any session of the clip in the tab in plain. The key it lands under, the
   * tab holds, told by `landedUnder` or, once `work` ends, the key this session holds.
   */
  whileEncrypting<T>(work: () => Promise<T>): Promise<T> {
    return this.tab.whileEncrypting(async () => {
      const result = await work();
      const held = this.holder.sourcedKey;
      if (held && this.tab.lastEncryption?.key !== held.key) this.landedUnder(held);
      return result;
    });
  }

  /**
   * This session's change of encryption landed under `held` (null: plain), on the clip as this
   * session shows it: the tab holds a key from now on, before a load that may find the clip
   * changed since.
   */
  landedUnder(held: SourcedKey | null) {
    if (!held) return;
    const { clip } = this.holder;
    const at = { createdAt: clip?.createdAt ?? null, version: clip?.version ?? 0 };
    this.tab.encryptedHere(held.key, { salt: held.salt, source: held.source, ...at });
  }
}
