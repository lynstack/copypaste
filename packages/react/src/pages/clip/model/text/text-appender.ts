import { openBytes, sealAppend, type SealedAppend } from "#/entities/clip";
import { api, type ClipAppendResponse } from "#/shared/api";
import { FOLD_AFTER_BYTES, FOLD_AFTER_UPDATES } from "#/shared/config";
import { eitherDeletesOthersWords } from "#/shared/crdt";
import type { TextToAppend } from "./clip-text.types";
import { assertTextFits } from "./save-errors";
import { assertMayLeave } from "./text-sealing";
import { clipTakenBase } from "./whole-save";
import type { ClipSession } from "../session/clip-session";

/** Whether the updates past the clip's state are due to be folded into it. */
const isFoldDue = (log: { updates: number; bytes: number }) =>
  log.updates >= FOLD_AFTER_UPDATES || log.bytes >= FOLD_AFTER_BYTES;

/** `sent` as an append sends it (`sealAppend`), and the key it is sealed under. */
type Sealed = { body: SealedAppend; key: CryptoKey | null };

/**
 * Saves the text by appending what this device holds beyond the server's text, merging what
 * other devices saved since, and folds the updates into the stored state once they pile up.
 */
export class TextAppender {
  constructor(private readonly session: ClipSession) {}

  /**
   * Appends `sent`, under the clip's key, never under another, then folds when the updates are
   * due (`fold`, whose failures leave them for the next save). Does nothing without a clip.
   * Throws TextTooLarge over the clip's limit, FoldNeeded when too large to append, NoClipTaken
   * from a doc that took no clip, what `assertMayLeave` throws, and the API's refusal.
   */
  async append(sent: TextToAppend, { keepalive }: { keepalive: boolean }) {
    const { state, slug, saver } = this.session;
    if (!state.clip) return;
    const sealed = await this.seal(sent);
    const res = await saver.sendAsFlight(
      sent,
      (saveId) => api.append(slug, { ...sealed.body, saveId }, { keepalive }),
      { keepsHistory: true },
    );
    if (!(await this.recordAppended(sent, res, sealed.key))) return;
    if (isFoldDue(res.log)) await this.fold();
  }
  /**
   * Appends `sent` at once with keepalive, outside the session's queue, beside the save named
   * `besideSaveId` in flight (`TextSaver.saveAlongside`), recording the answer as `append` does
   * but leaving any fold due to the saves queued behind it.
   */
  async appendAlongside(
    sent: TextToAppend,
    ids: { saveId: string; besideSaveId: string | undefined },
  ) {
    const { state, slug } = this.session;
    if (!state.clip) return;
    const sealed = await this.seal(sent);
    const { saveId, besideSaveId } = ids;
    const body = {
      ...sealed.body,
      saveId,
      ...(besideSaveId !== undefined ? { besideSaveId } : {}),
    };
    const res = await api.append(slug, body, { keepalive: true });
    await this.recordAppended(sent, res, sealed.key);
  }

  /**
   * `sent` sealed under the clip's key, as `append` describes; throws rather than send it
   * otherwise, or over no clip the doc took (`NoClipTaken`).
   */
  private async seal(sent: TextToAppend): Promise<Sealed> {
    const { state } = this.session;
    const { key, salt } = state;
    // Shown on screen, and saved once an edit makes it fit.
    assertTextFits(sent.text);
    assertMayLeave(state, key, salt);
    const { createdAt } = clipTakenBase(sent);
    return { body: await sealAppend(key, salt, { ...sent, createdAt }), key };
  }

  /**
   * Records that the server appended `sent`, sealed under `key`, as `res` says, merging what it
   * brought. Resolves false when a newer version overtook the answer, which then changes nothing
   * but the fold it may owe.
   */
  private async recordAppended(sent: TextToAppend, res: ClipAppendResponse, key: CryptoKey | null) {
    const { state, saver } = this.session;
    const { doc } = state;
    // One that doesn't open is left out, as on a load: a later state that holds it brings it.
    const opened = await Promise.all(res.missed.map((u) => openBytes(key, u).catch(() => null)));
    const missed = opened.filter((u) => u !== null);
    // Stored either way, however late the answer: words deleted mustn't stay readable in the
    // update that inserted them.
    if (missed.some((u) => eitherDeletesOthersWords(sent.update, u))) saver.oweFold();
    // An answer a newer version overtook (taken while it was on its way) changes nothing.
    if (!state.applyWithoutText(res)) return false;
    doc.markAppended(sent, missed, res.clip);
    this.session.saveIfUnsaved();
    return true;
  }

  /**
   * Folds the updates into the stored state by a save of the whole text and state. A save
   * refused, or one that fails, leaves them for the next: they stay readable, and once at their
   * cap the server asks for this save before any other. What it changed as it went (`toSave`)
   * is saved again, as any unsaved change.
   */
  private async fold() {
    const { saver, state } = this.session;
    try {
      await saver.sendWhole(state.doc.toSave(), { keepalive: false });
    } catch {
      this.session.saveIfUnsaved();
    }
  }
}
