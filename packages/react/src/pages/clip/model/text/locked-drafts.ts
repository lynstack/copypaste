import { type ClipKeyLock, clipKeys, type OpenedKey } from "#/entities/clip";
import type { DraftDoc } from "./clip-text.types";
import { sameEncryption } from "./refused-save";
import { openItem, sealedAs, type SealedCopy } from "./sealed-copy";
import type { DraftItem, SealedDraft } from "./unsaved-draft";
import type { ClipSession } from "../session/clip-session";

/** Text opened from a sealed draft was typed under a key: kept only sealed, as it was. */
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
 * key opens them or the user discards them. One the clip's key opens merges as an unencrypted
 * draft would; one under a key the clip no longer uses opens through a slot of that key (its lock
 * keeps a copy of them) whose key the tab holds, offered to copy, or else waits: for the
 * passphrase of its passphrase slot, or, under a secret link's alone, which no passphrase opens,
 * for the clip's key, or for the clip its link names to end, when the link's secret opens it to
 * copy.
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
   * Opens the drafts with `passphrase`, through each one's key's passphrase slot, offering their
   * text to copy; one whose key has none no passphrase opens. Resolves false when it opens none.
   */
  unlock(passphrase: string): Promise<boolean> {
    const { slug } = this.session;
    // Opened once per key: drafts kept by one load share it, and each derivation is slow.
    const keys = new Map<string, Promise<OpenedKey | null>>();
    return this.offerOpened((lock) => {
      const opened =
        keys.get(lock.keyId) ??
        clipKeys.openWithPassphrase(slug, lock.keyId, lock.slots, passphrase).catch(() => null);
      keys.set(lock.keyId, opened);
      return opened;
    });
  }

  /**
   * The clip the page's link names ended: offers to copy the text of each draft under a key that
   * the link's `secret` opens through a link slot, which no clip will take now. Resolves false
   * when none.
   */
  offerOpenedByLink(secret: string): Promise<boolean> {
    const { slug } = this.session;
    return this.offerOpened((lock) =>
      clipKeys.openWithLinkSecret(slug, lock.keyId, lock.slots, secret).catch(() => null),
    );
  }

  /** The user discarded the drafts. */
  discard() {
    this.held = [];
    this.show();
  }

  /**
   * Opens each draft the clip's key opens, merging it as an unencrypted one would be, and offers
   * to copy each one an earlier key of the clip sealed that the slot the session's key opened
   * through opens too (the clip has a new key since, which kept that slot). Once the first load
   * settled, the others wait for their own passphrase (`show`).
   */
  async openWithClipKey() {
    const { state, slug } = this.session;
    if (!this.settled || this.held.length === 0) return;
    const { key, keyId } = state;
    const opener = state.heldKey?.opener;
    if (opener) {
      await this.offerOpened((lock) =>
        lock.keyId === keyId
          ? Promise.resolve(null)
          : clipKeys.openWithOpeners(slug, lock.keyId, lock.slots, [opener]),
      );
    }
    for (const draft of [...this.held]) {
      if (!key || keyId !== draft.lock.keyId) continue;
      const item = await openItem(key, draft);
      // Another key since (or none): text typed under this one never merges into its text.
      if (!sameEncryption(state, { key, keyId })) return;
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
    const { phase } = state;
    const awaitsTheirKey = (draft: SealedDraft) =>
      phase.kind === "locked" && phase.on.keyId === draft.lock.keyId;
    const waitsForPassphrase = (draft: SealedDraft) =>
      draft.lock.slots.some((slot) => slot.kind === "passphrase") && !awaitsTheirKey(draft);
    state.setLockedDraft(this.settled && this.held.some(waitsForPassphrase));
    this.hooks.changed();
  }

  /**
   * Opens each draft with the clip key `keyFor` opens for its lock (null: none), offering its
   * text to copy. Resolves whether it opened any.
   */
  private async offerOpened(keyFor: (lock: ClipKeyLock) => Promise<OpenedKey | null>) {
    let opened = false;
    for (const draft of [...this.held]) {
      const found = await keyFor(draft.lock);
      const item = found && (await openItem(found.key.key, draft));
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

/** The text a draft holds, a doc's text for a doc. */
const textOf = (item: DraftItem) => ("words" in item ? item.words : item.doc.text);
