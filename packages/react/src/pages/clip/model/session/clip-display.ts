import { clipKeyLockOf, loadSeen, openText, type SealKey } from "#/entities/clip";
import type { ClipGetResponse, ClipLocked, ClipPayload } from "#/shared/api";
import type { Message } from "#/shared/i18n";
import { mergeText } from "#/shared/lib";
import type { ClipSession } from "./clip-session";
import type { LockedOn } from "./clip-state.types";
import { sealedPhase } from "./sealed-phase";
import type { DraftDoc, Incoming } from "../text/clip-text.types";
import { rescuedWords } from "../text/rescued";
import { ENCRYPTION_CHANGED } from "../text/save-errors";

const NEWER_FIRST: Message = (m) => m.clip.unsaved.newerFirst;

/** The clip a locked form (`ClipLocked`) is of, and the key and slots that open it. */
export const lockedOnOf = (c: ClipLocked): LockedOn => ({
  keyId: c.keyId,
  slots: c.keySlots,
  createdAt: c.createdAt,
  version: c.version,
});

/** Shows a clip the server sent: sealed, its text decrypted, or locked for the passphrase. */
export class ClipDisplay {
  // The doc an encryption change elsewhere locked out, merged once the new key opens the clip.
  private lockedOut: DraftDoc | null = null;

  constructor(private readonly session: ClipSession) {}

  /**
   * Shows a clip loaded from the server, asked for at `requestedAt` (epoch ms), and acts on what
   * the load tells: forgets the keys this device keeps that open nothing of it
   * (`forgetKeysOpeningNothing`), and settles the tab's burn-after-read choice, which may send a
   * write (`settleBurnChoice`). Shown sealed for its reveal, or its text unlocked with the key
   * this device keeps, this tab holds or the page's link makes for it (`keyAtHandFor`), else
   * locked on it.
   */
  async showLoaded(c: ClipGetResponse["clip"], requestedAt: number) {
    const { state } = this.session;
    await this.session.keys.ready();
    if ("locked" in c) {
      // Its slots tell which kept keys open nothing of it.
      const seen = { encrypted: true, keySlots: c.keySlots };
      this.session.keys.forgetKeysOpeningNothing(loadSeen(seen, requestedAt));
      return this.showLocked(lockedOnOf(c));
    }
    if ("sealed" in c) {
      this.session.actions.settleBurnChoice(c);
      state.setPhase(sealedPhase(c));
      return;
    }
    this.session.keys.forgetKeysOpeningNothing(loadSeen(c, requestedAt));
    await this.apply(c);
  }

  /**
   * Shows a clip from the server in place of the text here, unlocked with the key at hand
   * (`keyAtHandFor`) when the session holds none, else locked: asking for the passphrase, or for
   * the full link of a clip under a link's key.
   */
  async apply(c: ClipPayload) {
    const { state, inTab } = this.session;
    state.takeWholeClip(c);
    for (const news of inTab.takeNewsFor(c.createdAt)) state.notify(news, "info");
    if (!c.encrypted) {
      // Text typed while locked out of an encrypted clip never joins it as plaintext.
      this.lockedOut = null;
      if (state.key) state.notify((m) => m.clip.notice.encryptionOff, "info");
      // Before the key goes: text typed under it never sits in an unencrypted clip's editor.
      await this.showText(c, null, { replace: true });
      state.setKey(null);
      state.setPhase({ kind: "ready" });
      return;
    }
    const lock = clipKeyLockOf(c);
    if (!state.key && lock) await this.session.keys.restore(lock);
    const { key } = state;
    // The slot the key held opened through, which may open the clip's new key too.
    const formerOpener = state.heldKey?.opener;
    const triedClipKey = key !== null && state.keyId === c.keyId;
    // Opened under the key it was locked out of, as an unlock: text typed before merges in.
    if (triedClipKey && (await this.openUnderKey(c))) return this.mergeLockedOut();
    this.lockOut();
    // Re-keyed elsewhere: the new key, at hand (`keyAtHandFor`) or opened through the slot the
    // old one was, opens it as an unlock does, merging the text typed under the old one.
    const heldOlderKey = key !== null && !triedClipKey;
    if (heldOlderKey && lock) {
      await this.session.keys.restore(lock, formerOpener ? [formerOpener] : []);
      if (state.key && (await this.openUnderKey(c))) return this.mergeLockedOut();
      state.setKey(null);
    }
    const { createdAt, version } = c;
    this.showLockedOn({ keyId: c.keyId ?? "", slots: [], ...lock, createdAt, version });
  }

  /**
   * Shows an encrypted clip locked on `on`, as its locked form (`ClipLocked`) says: the text leaves
   * the editor (`lockOut`), then the key at hand for it (`KeyMemory.restore`, with the slot the
   * session's key was opened through) is taken and the clip loaded again proving it, which shows
   * it opened, or sealed for its reveal; with none, or should that load fail, it waits locked for
   * its passphrase or its full link.
   */
  async showLocked(on: LockedOn) {
    const { state, keys, loader } = this.session;
    const formerOpener = state.heldKey?.opener;
    this.lockOut();
    if (!(await keys.restore(on, formerOpener ? [formerOpener] : []))) return this.showLockedOn(on);
    // Locked meanwhile, unless the page still loads: the load then asks for the whole clip.
    if (state.phase.kind !== "loading") this.showLockedOn(on);
    if ((await loader.reloadHoldingQueue()) !== null) this.showLockedOn(on);
  }

  /**
   * Takes the clip's text out of the editor as the session loses its key: text typed under it is
   * rescued, offered to copy (left in the editor, it would be sent or stored as plaintext if the
   * clip turned unencrypted later), and kept to merge once the clip opens again (`mergeLockedOut`).
   */
  private lockOut() {
    const { state } = this.session;
    if (state.key) this.session.words.rescueUnsaved(ENCRYPTION_CHANGED);
    if (state.doc.unsaved) this.lockedOut = state.doc.toDraft(state.clip?.createdAt ?? null);
    state.doc.clear();
    state.setKey(null);
  }

  /** Shows the clip locked on `on`, asking for its passphrase or its full link. */
  private showLockedOn(on: LockedOn) {
    const { state } = this.session;
    const { phase } = state;
    const interrupted = state.textShown || (phase.kind === "locked" && phase.interrupted);
    state.setPhase({ kind: "locked", interrupted, on });
  }

  /**
   * Shows the clip locked on, waiting on a link's key, again under the key the link now opens:
   * opened if it does (`showLocked`). Any other phase stays as it is.
   */
  async showAgainForLink() {
    const { phase } = this.session.state;
    if (phase.kind === "locked") await this.showLocked(phase.on);
  }

  /** Shows `c`'s text under the session's key; resolves whether it opened it. */
  private async openUnderKey(c: ClipPayload): Promise<boolean> {
    const { state } = this.session;
    const held = state.heldKey;
    if (!held) return false;
    try {
      await this.showText(c, held, { replace: true });
    } catch {
      return false;
    }
    state.setPhase({ kind: "ready" });
    return true;
  }

  /**
   * Unlocked under the clip's key: merges the text this device had unsaved when it was locked
   * out on the same clip, by its CRDT or else as text, and withdraws the rescued text offered to
   * copy, shown or waiting on a save (`WordRescue.rescueOnceSaved`), offering only what didn't
   * merge. Rescued text the person dismissed is not wanted, and stays out.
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
   * Shows the server's text under `under` (null for an unencrypted clip), merged with the text
   * here: by its CRDT when both grew from the same seed, else as text (`takeMerged`). With
   * `replace`, it takes the place of the text here. Text that didn't merge is offered to copy,
   * saying `unmerged` when given. Throws, changing nothing, if it can't decrypt.
   */
  async showText(
    c: ClipPayload,
    under: SealKey | null,
    { replace, unmerged }: { replace: boolean; unmerged?: Message },
  ) {
    const { doc } = this.session.state;
    const opened = await openText(c, under);
    const incoming = doc.read({ ...opened, version: c.version, createdAt: c.createdAt });
    if (replace) doc.clear();
    else if (!doc.fits(incoming)) return this.takeMerged(incoming, unmerged);
    doc.take(incoming);
  }

  /**
   * Takes the server's text grown from another seed, with this device's unsaved changes made
   * again on it, as edits of its own. Its text where the server's text changed the same part is
   * offered to copy, and its other changes there are said to be lost. When they can't merge, all
   * of its unsaved text is offered to copy.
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
