import type { KeyLock } from "#/entities/clip";
import { deriveKey, importLinkKey } from "#/shared/crypto";
import type { DraftDoc } from "./clip-text.types";
import { sameEncryption } from "./refused-save";
import { openItem, sealedAs, type SealedCopy } from "./sealed-copy";
import type { DraftItem, SealedDraft } from "./unsaved-draft";
import type { ClipSession } from "../session/clip-session";

/** Words opened from a sealed draft are typed under a key: kept only sealed, as they were. */
type Hooks = {
  /** Offers `text` to copy. */
  offer(text: string, storedAs: SealedCopy): void;
  /** Merges `doc` into the clip's text where it can be typed, or offers it to copy. */
  restoreDoc(doc: DraftDoc, storedAs: SealedCopy): void;
  /** The drafts held changed, so what the session keeps did too. */
  changed(): void;
};

/**
 * The drafts an earlier load kept sealed, from when the session takes them from storage until a
 * key opens them or the user discards them. One the clip's key opens merges as a plain draft
 * would; one under a passphrase's key the clip no longer uses waits for that passphrase, and one
 * under a secret link's key, which no passphrase opens, for the clip's key, or for the clip its
 * link names to end, when the link's secret opens it to copy.
 */
export class LockedDrafts {
  private held: SealedDraft[] = [];
  // Whether the first load settled, so the clip and its key show what a draft belongs to.
  private settled = false;

  constructor(
    private readonly session: ClipSession,
    private readonly hooks: Hooks,
  ) {}

  /** The drafts held, for the session to keep again. */
  get drafts(): readonly SealedDraft[] {
    return this.held;
  }

  add(draft: SealedDraft) {
    this.held.push(draft);
  }

  /** The first load settled: from now on the clip and its key show what a draft belongs to. */
  settle() {
    this.settled = true;
  }

  /**
   * Opens the drafts with `passphrase`, derived for each one's key, offering their words to copy;
   * one under a link's key no passphrase opens. Resolves false when it opens none.
   */
  unlock(passphrase: string): Promise<boolean> {
    // Derived once per lock: drafts kept by one load share it, and each derivation is slow.
    const keys = new Map<string, Promise<CryptoKey | null>>();
    return this.offerOpened((lock) => {
      if (lock.kind !== "passphrase") return Promise.resolve(null);
      const { salt, kdfIterations } = lock;
      const id = `${kdfIterations}:${salt}`;
      const key = keys.get(id) ?? deriveKey(passphrase, salt, kdfIterations).catch(() => null);
      keys.set(id, key);
      return key;
    });
  }

  /**
   * The clip the page's link names ended: offers to copy the words of each draft under a link's
   * key that the link's `secret` opens, which no clip will take now. Resolves false when none.
   */
  offerOpenedByLink(secret: string): Promise<boolean> {
    return this.offerOpened((lock) =>
      lock.kind === "link" ? linkKeyFor(secret, lock.salt) : Promise.resolve(null),
    );
  }

  /** The user gave the drafts up. */
  discard() {
    this.held = [];
    this.show();
  }

  /**
   * Opens each draft the clip's key opens, merging it as a plain one would be. Once the first
   * load settled, the others wait for their own passphrase (`show`).
   */
  async openWithClipKey() {
    const { state } = this.session;
    if (!this.settled || this.held.length === 0) return;
    const { key, salt } = state;
    for (const draft of [...this.held]) {
      if (!key || salt !== draft.lock.salt) continue;
      const item = await openItem(key, draft);
      // Another key since (or none): words typed under this one never merge into its text.
      if (!sameEncryption(state, { key, salt })) return;
      if (!item || !this.release(draft)) continue;
      const storedAs = sealedAs(draft);
      if ("words" in item) this.hooks.offer(item.words, storedAs);
      else this.hooks.restoreDoc(item.doc, storedAs);
    }
    this.show();
  }

  /** Lets the drafts go and returns them, for the caller to return to storage. */
  takeBack(): SealedDraft[] {
    const drafts = this.held;
    this.held = [];
    return drafts;
  }

  /**
   * Shows that drafts wait for a passphrase of their own: those under a passphrase's key, unless
   * the clip waits for the very key they were sealed under, which opens them with it.
   */
  private show() {
    const { state } = this.session;
    const { clip, phase } = state;
    const awaitsTheirKey = (draft: SealedDraft) =>
      phase.kind === "locked" && clip?.encrypted === true && clip.salt === draft.lock.salt;
    const waitsForPassphrase = (draft: SealedDraft) =>
      draft.lock.kind === "passphrase" && !awaitsTheirKey(draft);
    state.setLockedDraft(this.settled && this.held.some(waitsForPassphrase));
    this.hooks.changed();
  }

  /**
   * Opens each draft with the key `keyFor` makes for its lock (null: none), offering its words to
   * copy. Resolves whether it opened any.
   */
  private async offerOpened(keyFor: (lock: KeyLock) => Promise<CryptoKey | null>) {
    let opened = false;
    for (const draft of [...this.held]) {
      const key = await keyFor(draft.lock);
      const item = key && (await openItem(key, draft));
      if (!item || !this.release(draft)) continue;
      opened = true;
      this.hooks.offer(textOf(item), sealedAs(draft));
    }
    this.show();
    return opened;
  }

  /** Takes `draft` off the list; false if it was taken already. */
  private release(draft: SealedDraft): boolean {
    if (!this.held.includes(draft)) return false;
    this.held = this.held.filter((d) => d !== draft);
    return true;
  }
}

/** The key `secret` makes for `salt`; null for a salt storage holds unreadable. */
const linkKeyFor = (secret: string, salt: string) => importLinkKey(secret, salt).catch(() => null);

/** The words a draft holds, a doc's text for a doc. */
const textOf = (item: DraftItem) => ("words" in item ? item.words : item.doc.text);
