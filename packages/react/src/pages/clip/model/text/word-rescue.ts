import type { ClipKeyLock } from "#/entities/clip";
import type { Message } from "#/shared/i18n";
import { WORDS_SEPARATOR, joinWords, rescue, rescuedWords, type Rescued } from "./rescued";
import { sealCopy } from "./sealed-copy";
import type { ClipSession } from "../session/clip-session";

const SAME_PART: Message = (m) => m.clip.unsaved.samePart;

/**
 * Offers text the server never got for copying, before the server's clip replaces it. A closed
 * editor has no screen left, so the next editor on the clip offers it.
 */
export class WordRescue {
  // The text last offered, so one refusal offers it once; an edit clears it.
  private givenUp: string | null = null;
  private release: (() => void) | null = null;

  constructor(private readonly session: ClipSession) {}

  /**
   * Offers this device's unsaved text, with why it wasn't saved. With the editor closed, the
   * next editor offers it and the doc reverts to the server's text (`ClipText.revert`). Returns
   * whether text went on offer: false when none is unsaved, the same unsaved text was rescued
   * already since the last edit, or the text was only emptied, leaving nothing to copy.
   */
  rescueUnsaved(reason: Message): boolean {
    const held = this.giveUp(reason);
    return held !== null && this.offerGivenUp(held);
  }

  /**
   * `rescueUnsaved` for a fetch that found the clip re-keyed or sealed, which the save in flight
   * may have reached first: text it carries is offered once the saves queued settle, unless it
   * committed. Other text is offered now.
   */
  rescueOnceSaved(reason: Message) {
    const held = this.giveUp(reason);
    if (!held) return;
    if (rescuedWords(held) !== this.session.saver.textInFlight) {
      this.offerGivenUp(held);
      return;
    }
    const { state } = this.session;
    state.setAwaitingSave(held);
    void state.serialize(async () => {
      if (state.awaitingSave !== held) return;
      state.setAwaitingSave(null);
      // After any offered while it waited.
      this.offerGivenUp(held, { join: true });
    });
  }

  /** Whether `text` waits on a save in flight to be offered (`rescueOnceSaved`). */
  waits(text: string) {
    const { awaitingSave } = this.session.state;
    return awaitingSave !== null && rescuedWords(awaitingSave) === text;
  }

  /**
   * Stops waiting to offer rescued text that is `text`, which a save committed or a merge brought
   * back.
   */
  withdraw(text: string) {
    if (this.waits(text)) this.session.state.setAwaitingSave(null);
  }

  /** Rescued text on offer saying `from` says `to`, which covers it, instead; false if none. */
  restate(from: Message, to: Message): boolean {
    const { state } = this.session;
    const { rescued } = state;
    if (rescued?.reason !== from) return false;
    state.setRescued({ ...rescued, reason: to });
    return true;
  }

  /** Whether rescued text waits on a save in flight to be offered (`rescueOnceSaved`). */
  get waiting() {
    return this.session.state.awaitingSave !== null;
  }

  /**
   * This device's unsaved text to offer saying `reason`; null when none, or the same text was
   * rescued already since the last edit, whatever the reason.
   */
  private giveUp(reason: Message): Rescued | null {
    const { state } = this.session;
    const { doc } = state;
    const words = doc.text;
    if (!doc.unsaved) return null;
    // A refusal and the reload after it may both rescue the same text.
    if (words === this.givenUp) return null;
    this.givenUp = words;
    return this.rescued(words, reason);
  }

  /**
   * `words` offered saying `reason`, typed under the encryption the clip has now: as plaintext, or
   * under its key, with a copy sealed under it.
   */
  private rescued(words: string, reason: Message): Rescued {
    const { encryption } = this.session.state;
    // Typed as plaintext while encryption turns on: kept sealed once the tab holds its key, else
    // as plaintext.
    return rescue(words, reason, encryption.storedAs(words, encryption.typedInPlain));
  }

  /**
   * Offers rescued text, in place of what is on offer or after it; with the editor closed, to
   * the next editor, reverting the doc. Returns whether any was.
   */
  private offerGivenUp(held: Rescued, { join = false } = {}): boolean {
    const { state, autosave, inTab } = this.session;
    // Erased text is unsaved too, but leaves nothing to copy.
    const offered = rescuedWords(held) !== "";
    if (!autosave.isClosed()) {
      if (offered) state.setRescued(join ? (shown) => joinWords(shown, held) : held);
      return offered;
    }
    if (offered) inTab.handOverWords(held);
    // Shown again (React's `<Activity>`), it shows the server's text and catches up from there.
    state.doc.revert();
    return offered;
  }

  /**
   * Offers the text of this device's a merge left out (`TextMerge.conflicts`), saying `reason`,
   * and says so where what it left out was only deleted text or whitespace.
   */
  offerUnmerged(conflicts: readonly string[], reason: Message = SAME_PART) {
    const words = conflicts.filter((ours) => ours.trim() !== "");
    if (words.length > 0) this.offer(words.join(WORDS_SEPARATOR), reason);
    if (words.length < conflicts.length) {
      this.session.state.notify((m) => m.clip.notice.samePartKept);
    }
  }

  /** Offers `words` to copy, saying `reason`, after any offered already. */
  private offer(words: string, reason: Message) {
    const { state, autosave, inTab } = this.session;
    const offered = this.rescued(words, reason);
    if (autosave.isClosed()) inTab.handOverWords(offered);
    else state.setRescued((shown) => joinWords(shown, offered));
  }

  /**
   * This tab encrypted the clip under `key`, whose lock is `lock`: rescued text, offered here,
   * waiting on a save or left for the next editor, is kept only sealed from now on, each piece
   * under a copy sealed with it, which goes wherever the piece goes.
   */
  sealEarlier(key: CryptoKey, lock: ClipKeyLock) {
    const { state, inTab } = this.session;
    const held = [state.rescued, inTab.waitingWords, state.awaitingSave];
    for (const piece of held.flatMap((r) => r?.pieces ?? [])) {
      if (piece.storedAs === "plain" || piece.storedAs === null)
        piece.storedAs = sealCopy(key, lock, piece.words);
    }
  }

  /** Forgets which text was last rescued (`givenUp`): after an edit, the text on screen is new. */
  edited() {
    this.givenUp = null;
  }

  /** Takes rescued text other editors on the clip handed over, now and as it comes. */
  open() {
    const { state, inTab } = this.session;
    this.release = inTab.claimWords((words) =>
      state.setRescued((shown) => joinWords(shown, words)),
    );
  }

  /** Rescued text offered here but not dismissed outlives the editor: the next one offers it. */
  close() {
    const { state, inTab } = this.session;
    this.release?.();
    this.release = null;
    if (!state.rescued) return;
    inTab.handOverWords(state.rescued);
    // Shown again (Next.js, Strict Mode), `open` offers it once more.
    state.setRescued(null);
  }
}
