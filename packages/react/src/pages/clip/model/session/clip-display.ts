import { keyLockOf, openText } from "#/entities/clip";
import type { ClipGetResponse, ClipPayload } from "#/shared/api";
import type { Message } from "#/shared/i18n";
import { mergeText } from "#/shared/lib";
import type { ClipSession } from "./clip-session";
import { sealedPhase } from "./sealed-phase";
import type { DraftDoc, Incoming } from "../text/clip-text.types";
import { rescuedWords } from "../text/rescued";
import { ENCRYPTION_CHANGED } from "../text/save-errors";

const NEWER_FIRST: Message = (m) => m.clip.unsaved.newerFirst;

/** Shows a clip the server sent: sealed, its text decrypted, or locked for the passphrase. */
export class ClipDisplay {
  // The doc an encryption change elsewhere locked out, merged once the new key opens the clip.
  private lockedOut: DraftDoc | null = null;

  constructor(private readonly session: ClipSession) {}

  /**
   * Shows a clip loaded from the server, asked for at `requestedAt` (epoch ms), unlocked with the
   * key this device keeps, this tab holds or the page's link makes for it (`keyAtHandFor`).
   */
  async open(c: ClipGetResponse["clip"], requestedAt: number) {
    const { state } = this.session;
    await this.session.keys.ready();
    await this.session.keys.link.take(c);
    if ("sealed" in c) {
      this.session.actions.settleBurnChoice(c);
      state.setPhase(sealedPhase(c, this.session.keys.keyAtHandFor(keyLockOf(c)) !== null));
      return;
    }
    this.session.keys.forgetKeysOpeningNothing({
      found: { salt: c.encrypted ? c.salt : null },
      requestedAt,
    });
    await this.apply(c);
  }

  /**
   * Shows a clip from the server in place of the text here, unlocked with the key at hand
   * (`keyAtHandFor`) when the session holds none, else locked: asking for the passphrase, or for
   * the full link of a clip under a link's key.
   */
  async apply(c: ClipPayload) {
    const { state, inTab } = this.session;
    await this.session.keys.link.take(c);
    state.takeWholeClip(c);
    for (const news of inTab.takeNewsFor(c.createdAt)) state.notify(news, "info");
    if (!c.encrypted) {
      // Words typed while locked out of an encrypted clip never join it as plain text.
      this.lockedOut = null;
      if (state.key) state.notify((m) => m.clip.notice.encryptionOff, "info");
      // Before the key goes: words typed under it never sit in a plain clip's editor.
      await this.showText(c, null, { replace: true });
      state.setKey(null);
      state.setPhase({ kind: "ready" });
      return;
    }
    const lock = keyLockOf(c);
    if (!state.key && lock) this.session.keys.restore(lock);
    const { key } = state;
    const triedClipKey = key !== null && state.salt === c.salt;
    if (triedClipKey && (await this.openUnderKey(c))) {
      this.lockedOut = null;
      return;
    }
    // Words typed under the lost key leave the editor, offered to copy: kept on, they would be
    // sent in plain, or stored, if the clip turned plain later.
    if (key) this.session.words.rescueUnsaved(ENCRYPTION_CHANGED);
    if (state.doc.unsaved) this.lockedOut = state.doc.toDraft(state.clip?.createdAt ?? null);
    state.doc.clear();
    state.setKey(null);
    // Re-keyed elsewhere: the new key, at hand (`keyAtHandFor`), opens it as an unlock does,
    // merging the words typed under the old one.
    const heldOlderKey = key !== null && !triedClipKey;
    if (heldOlderKey && lock) {
      this.session.keys.restore(lock);
      if (state.key && (await this.openUnderKey(c))) return this.mergeLockedOut();
      state.setKey(null);
    }
    const { phase } = state;
    const interrupted = state.textShown || (phase.kind === "locked" && phase.interrupted);
    state.setPhase({ kind: "locked", interrupted });
  }

  /**
   * Shows the clip waiting on a link's key again, under the key the link now makes: the sealed
   * clip shown, offered for a reveal if it opens its key check; the locked one, opened if it
   * opens it. Any other phase stays as it is.
   */
  async showAgainForLink() {
    const { state, keys } = this.session;
    const { phase } = state;
    if (phase.kind === "sealed") {
      await keys.link.take(phase.clip);
      state.setPhase(sealedPhase(phase.clip, keys.keyAtHandFor(keyLockOf(phase.clip)) !== null));
      return;
    }
    const stored = state.storedClip();
    if (phase.kind === "locked" && stored) await this.apply(stored);
  }

  /** Shows `c`'s text under the session's key; resolves whether it opened it. */
  private async openUnderKey(c: ClipPayload): Promise<boolean> {
    const { state } = this.session;
    const { key } = state;
    if (!key) return false;
    try {
      await this.showText(c, key, { replace: true });
    } catch {
      return false;
    }
    state.setPhase({ kind: "ready" });
    return true;
  }

  /**
   * Unlocked under the clip's key: merges the words this device had unsaved when it was locked
   * out on the same clip, by their CRDT or else as text, and withdraws the offer to copy them,
   * made or waiting on a save (`WordRescue.rescueOnceSaved`), offering only what didn't merge.
   * Words whose offer was dismissed are not wanted, and stay out.
   */
  mergeLockedOut() {
    const held = this.lockedOut;
    this.lockedOut = null;
    const { state, words } = this.session;
    if (!held) return;
    const shown = state.rescued && rescuedWords(state.rescued);
    const offered = shown?.includes(held.text) ?? false;
    if (!offered && !words.waits(held.text)) return;
    const unmerged = state.doc.restoreKept(held, state.clip?.createdAt ?? null);
    if (!unmerged) return;
    words.withdraw(held.text);
    if (shown === held.text) state.setRescued(null);
    this.session.words.offerUnmerged(unmerged);
  }

  /**
   * Shows the server's text under `key` (null for a plain clip), merged with the text here: by
   * its CRDT when both grew from the same seed, else as text (`takeMerged`). With `replace`, it
   * takes the place of the text here. Words that didn't merge are offered to copy, saying
   * `unmerged` when given. Throws, changing nothing, if it can't decrypt.
   */
  async showText(
    c: ClipPayload,
    key: CryptoKey | null,
    { replace, unmerged }: { replace: boolean; unmerged?: Message },
  ) {
    const { doc } = this.session.state;
    const opened = await openText(c, key);
    const incoming = doc.read({ ...opened, version: c.version, createdAt: c.createdAt });
    if (replace) doc.clear();
    else if (!doc.fits(incoming)) return this.takeMerged(incoming, unmerged);
    doc.take(incoming);
  }

  /**
   * Takes the server's text grown from another seed, with this device's unsaved changes made
   * again on it, as edits of its own. Its words where the server's text changed the same part are
   * offered to copy, and its other changes there are said to be lost; all of them, when the merge
   * gives up.
   */
  private takeMerged(incoming: Incoming, unmerged: Message | undefined) {
    const { state, words } = this.session;
    const { doc } = state;
    if (!doc.unsaved) return doc.take(incoming);
    const base = doc.sharedText;
    const merged = base === null ? null : mergeText(base, doc.text, incoming.text);
    if (!merged) {
      words.rescueUnsaved(unmerged ?? NEWER_FIRST);
      return doc.take(incoming);
    }
    doc.take(incoming);
    doc.edit(merged.text);
    words.offerUnmerged(merged.conflicts, unmerged);
  }
}
