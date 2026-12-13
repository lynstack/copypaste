import type { Message } from "#/shared/i18n";
import { randomUuid } from "#/shared/lib";
import type { DraftDoc } from "./clip-text.types";
import { DraftSealer } from "./draft-sealer";
import { LockedDrafts } from "./locked-drafts";
import {
  joinWords,
  rescue,
  rescuedWords,
  WORDS_SEPARATOR,
  type Rescued,
  type RescuedPiece,
  type StoredAs,
} from "./rescued";
import type { SealedCopy } from "./sealed-copy";
import { keepDrafts, returnDrafts, takeDrafts, type Draft } from "./unsaved-draft";
import type { ClipSession } from "../session/clip-session";

const REASON: Message = (m) => m.clip.unsaved.pageClosed;

/**
 * Keeps what the session would lose to a discarded tab while the page is hidden, the editor open
 * or closed: each piece of rescued text, and the doc, as plaintext or sealed under its own key.
 */
export class DraftKeeper {
  // Under which this session's drafts are kept among those of the tab.
  private readonly id = randomUuid();
  // Text taken from storage, until the clip loads and shows whether it holds it.
  private offered: string | null = null;
  // A doc taken from storage, until the clip loads and it can be merged.
  private pending: DraftDoc | null = null;
  /** The sealed drafts an earlier load kept, until a passphrase opens them or they're discarded. */
  readonly locked: LockedDrafts;
  private readonly sealer: DraftSealer;
  // Sealed copies still sealing, each written once it ends.
  private readonly awaited = new WeakSet<SealedCopy>();
  private listening = false;
  private closed = false;
  private unsubscribe: (() => void) | null = null;
  private leaveTab: (() => void) | null = null;

  constructor(private readonly session: ClipSession) {
    this.locked = new LockedDrafts(session, {
      offer: (text, storedAs) => this.offer(text, storedAs),
      restoreDoc: (doc, storedAs) => this.restoreDoc(doc, storedAs),
      changed: this.sync,
    });
    this.sealer = new DraftSealer(session, {
      doc: () => this.docToKeep(),
      sealed: () => {
        if (document.visibilityState === "hidden") this.write();
      },
    });
    session.state.onKeyChanged(() => {
      if (!this.listening) return;
      void this.locked.openWithClipKey();
      // Typed under this key from now on: sealed under it at once.
      void this.sealer.now();
    });
  }

  /** Offers text an earlier load kept, at once: a hide before the clip loads keeps it again. */
  open() {
    this.closed = false;
    this.listen();
    // A second open of this page load (Strict Mode, Activity) finds its own drafts left.
    const words: string[] = [];
    for (const draft of takeDrafts(this.session.slug)) {
      if (draft.lock) {
        this.locked.add(draft);
        continue;
      }
      const { item } = draft;
      if ("words" in item) words.push(item.words);
      // One doc merges; the others, kept by other editors of the earlier load, are offered.
      else if (this.pending) words.push(item.doc.text);
      else this.pending = item.doc;
    }
    // Typed as plaintext, kept sealed under the key another session in this tab gave the clip.
    if (this.pending && this.session.state.encryption.draftKey) void this.sealer.now();
    const joined = [...new Set(words)].join(WORDS_SEPARATOR);
    if (!joined) return;
    this.offered = joined;
    // Kept as plaintext by the earlier load, so typed as plaintext.
    this.offer(joined, "plain");
  }

  /**
   * The editor closed: the drafts stay while the session still holds text the server lacks.
   * Drafts an earlier load kept that it hasn't merged or opened go back to storage, for the next
   * editor on the clip or the next load.
   */
  close() {
    const unresolved: Draft[] = this.locked.takeBack();
    if (this.pending) unresolved.push({ lock: null, item: { doc: this.pending } });
    returnDrafts(this.session.slug, unresolved);
    this.pending = null;
    this.offered = null;
    this.closed = true;
    this.session.state.setLockedDraft(false);
    this.sync();
  }

  /**
   * Merges what an earlier load kept, once the first load settled, whatever it found: text the
   * clip turns out to hold are no longer offered, a kept doc merges into the text where it can be
   * typed, by its CRDT or else as text, or is offered to copy, and sealed drafts open once a key
   * of theirs is held.
   */
  mergeAfterFirstLoad() {
    const { state } = this.session;
    const words = this.offered;
    this.offered = null;
    const shown = state.rescued && rescuedWords(state.rescued);
    if (words !== null && shown === words && state.doc.text === words) state.setRescued(null);
    const kept = this.pending;
    this.pending = null;
    this.locked.settle();
    // Kept as plaintext by the earlier load, so typed as plaintext.
    if (kept) this.restoreDoc(kept, "plain");
    void this.locked.openWithClipKey();
  }

  /**
   * Merges a doc an earlier load kept into the clip it was typed on, or offers its text to copy.
   */
  private restoreDoc(kept: DraftDoc, as: StoredAs) {
    const { state, words } = this.session;
    const { doc } = state;
    if (kept.text === doc.text) return;
    // A clip deleted, burned or expired since, or made again under the name, never takes an
    // earlier load's text without the person pasting it.
    const unmerged = state.getSnapshot().editing
      ? doc.restoreKept(kept, state.clip?.createdAt ?? null)
      : null;
    if (unmerged) words.offerUnmerged(unmerged);
    else this.offer(kept.text, as);
  }

  /**
   * Offers `text` to copy, kept `as` it was by the earlier load: as plaintext, unless a session in
   * this tab encrypted the clip since (`EncryptionChanges.storedAs`), or sealed as it was.
   */
  private offer(text: string, as: StoredAs) {
    const { state } = this.session;
    const storedAs = as === "plain" ? state.encryption.storedAs(text, true) : as;
    state.setRescued((shown) => joinWords(shown, rescue(text, REASON, storedAs)));
  }

  /**
   * Whether the session holds text the server lacks, to keep for a discarded tab: the open
   * editor's unsaved text, and a closed editor's while a save may still carry it; rescued text
   * offered, waiting on a save, or handed to the next editor; and drafts an earlier load kept,
   * not yet merged or opened. Unlike `ClipSession.leavingLosesWords`, not a read-only clip's text,
   * which is no draft to save again, and saves in flight count, as a discard drops them.
   */
  private holdsWordsToKeep() {
    const { state, autosave, words } = this.session;
    return (
      (!this.closed && state.doc.unsaved) ||
      state.rescued !== null ||
      words.waiting ||
      autosave.hasPendingSaves() ||
      this.handedOver() !== null ||
      this.pending !== null ||
      this.locked.drafts.length > 0
    );
  }

  /** Rescued text this closed editor left for the next one on the clip, until one takes it. */
  private handedOver(): Rescued | null {
    return this.closed ? this.session.inTab.waitingWords : null;
  }

  /**
   * The pieces of rescued text this session holds: offered here, waiting on a save in flight to
   * be, or left for the next editor.
   */
  private pieces(): RescuedPiece[] {
    const { rescued, awaitingSave } = this.session.state;
    return [rescued, awaitingSave, this.handedOver()].flatMap((r) => r?.pieces ?? []);
  }

  /** The doc with unsaved text, unless it is offered already as one piece (a sealed clip). */
  private unofferedDoc(): DraftDoc | null {
    const { doc, clip } = this.session.state;
    if (!doc.unsaved || this.pieces().some((piece) => piece.words === doc.text)) return null;
    return doc.toDraft(clip?.createdAt ?? null);
  }

  /** `piece` as kept: as plaintext if it may be, else as its sealed copy once that is sealed. */
  private pieceDraft(piece: RescuedPiece): Draft | null {
    if (piece.storedAs === "plain") {
      const plain = this.session.state.encryption.plainWordsStorable;
      return plain ? { lock: null, item: { words: piece.words } } : null;
    }
    const sealed = piece.storedAs;
    if (!sealed || sealed.draft) return sealed?.draft ?? null;
    if (!this.awaited.has(sealed)) {
      this.awaited.add(sealed);
      void sealed.filled.then(() => {
        if (this.listening) this.sync();
      });
    }
    return null;
  }

  /** The doc to keep: an earlier load's still to merge, else the unsaved doc not offered. */
  private docToKeep(): DraftDoc | null {
    return this.pending ?? this.unofferedDoc();
  }

  /**
   * The doc as kept (`docToKeep`): an earlier load's as plaintext while plaintext may be stored,
   * as it was typed as plaintext; else, with the session's `draftKey`, as last sealed under it;
   * else as plaintext while text may be stored at all; else not kept.
   */
  private docDraft(): Draft | null {
    const { state } = this.session;
    if (this.pending && state.encryption.plainWordsStorable) {
      return { lock: null, item: { doc: this.pending } };
    }
    const doc = this.docToKeep();
    if (!doc) return null;
    // Not a plaintext doc kept before the key arrived, even until the first seal under it ends.
    if (state.encryption.draftKey) return this.sealer.draft;
    // A safeguard: a tab locked out of its clip clears the doc before any plaintext is kept.
    return state.encryption.wordsStorable ? { lock: null, item: { doc } } : null;
  }

  private listen() {
    if (this.listening) return;
    this.listening = true;
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("pagehide", this.onHide);
    window.addEventListener("pageshow", this.sync);
    this.unsubscribe = this.session.state.subscribe(this.onChange);
    // What is kept, and under which key, follows encryption turned on by any of the tab's sessions.
    this.leaveTab = this.session.inTab.join({
      changed: this.sync,
      encryptedHere: (key, committed) => {
        this.session.adoptTabEncryption(key, committed);
        // Kept sealed under it from now on, though this session takes it only later.
        void this.sealer.now();
      },
    });
  }

  private detach() {
    if (!this.listening) return;
    this.listening = false;
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("pagehide", this.onHide);
    window.removeEventListener("pageshow", this.sync);
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.leaveTab?.();
    this.leaveTab = null;
    this.sealer.cancel();
  }

  private readonly onChange = () => {
    if (this.session.state.encryption.draftKey && this.docToKeep()) this.sealer.later();
    this.sync();
  };

  // Kept only while hidden: a visible page isn't discarded, and a duplicated tab gets no copy.
  private readonly sync = () => {
    if (!this.holdsWordsToKeep()) {
      this.sealer.forget();
      this.drop();
      if (this.closed) this.detach();
      return;
    }
    if (document.visibilityState === "hidden") this.write();
    else this.drop();
  };

  private readonly onVisibility = () => {
    this.sync();
    if (document.visibilityState === "hidden") this.sealAgainOnHide();
  };

  private readonly onHide = () => {
    this.write();
    this.sealAgainOnHide();
  };

  /**
   * The hide wrote the doc as last sealed, at once: the page may be frozen any moment. One sealed
   * again from now writes itself if the page still runs when it ends.
   */
  private sealAgainOnHide() {
    if (this.session.state.encryption.draftKey && this.docToKeep()) void this.sealer.now();
  }

  private drop() {
    keepDrafts(this.session.slug, this.id, []);
  }

  // Writes what this session keeps at once, each draft as `pieceDraft` and `docDraft` say.
  private readonly write = () => {
    if (!this.holdsWordsToKeep()) return this.drop();
    const pieces = this.pieces().map((piece) => this.pieceDraft(piece));
    const drafts = [...this.locked.drafts, ...pieces, this.docDraft()];
    // A sealed copy goes with every piece opened from it: kept once.
    keepDrafts(this.session.slug, this.id, [...new Set(drafts.filter((d) => d !== null))]);
  };
}
