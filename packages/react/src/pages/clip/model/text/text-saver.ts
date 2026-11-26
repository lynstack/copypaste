import { needsFold, textFitsSite, type SealedText } from "#/entities/clip";
import { api, siteLimits } from "#/shared/api";
import type { Message } from "#/shared/i18n";
import { randomUuid } from "#/shared/lib";
import type { TextToSave } from "./clip-text.types";
import { encryptionOf, mergeAfterStale, refusedUnderReplacedKey } from "./refused-save";
import { assertTextFits, RefusalStands } from "./save-errors";
import { besideSaveIdFor, type Flight, type SaveBase } from "./save-flight";
import { sealForClip } from "./text-sealing";
import { clipTakenBase, createBody, wholeSaveBody } from "./whole-save";
import type { ClipSession } from "../session/clip-session";

const CHANGED_WHILE_SAVING: Message = (m) => m.clip.unsaved.changedWhileSaving;

/** Sends the text to the server for autosave, and decides what a refused save means. */
export class TextSaver {
  // An append left deleted words readable in a stored update: a whole save leaves them out.
  private foldOwed = false;
  // The save of the text on its way, by its id, and what it was taken over (`sendAsFlight`).
  private sending: Flight | null = null;

  constructor(private readonly session: ClipSession) {}

  /** A whole save is owed (`foldOwed`); the save running sends it next. */
  oweFold() {
    this.foldOwed = true;
  }

  /**
   * Records that the server holds `sent`, sealed as `sealed`, at `saved`. Saved without its state,
   * the doc regrows from the seed every reader now takes, offering the changes that didn't merge.
   */
  recordSaved(sent: TextToSave, sealed: SealedText, saved: { version: number; createdAt: string }) {
    const { state, words } = this.session;
    const { doc } = state;
    const compacted = sealed.state === undefined ? doc.compact(sent, sealed.content) : null;
    doc.markSaved(compacted?.saved ?? sent, saved);
    if (compacted) words.offerUnmerged(compacted.conflicts);
    if (compacted?.givenUp) words.offerUnmerged([compacted.givenUp], CHANGED_WHILE_SAVING);
    this.session.saveIfUnsaved();
  }

  /**
   * Saves this device's unsaved words, or creates the clip, one save at a time. When other
   * devices' saves landed first, merges theirs and sends again, until the server holds these
   * words or a merged save of another device's already does.
   */
  save({ keepalive }: { keepalive: boolean }) {
    const { state, loader } = this.session;
    const { doc } = state;
    const opts = { keepalive };
    return state.serialize(async () => {
      let fold = false;
      for (let attempt = 1; ; attempt++) {
        const existing = state.clip;
        if (existing && !doc.unsaved && !this.foldOwed) return;
        if (!existing) doc.startNew();
        // Words deleted mustn't stay readable on the server beside an update until a fold.
        const appends = existing !== null && !fold && !this.foldOwed && !doc.deletesStoredWords;
        const sent = appends ? doc.toAppend() : doc.toSave();
        const from = encryptionOf(state);
        try {
          if (!("update" in sent)) return await this.sendWhole(sent, opts);
          await this.session.appender.append(sent, opts);
          // Owed by this append: sent next, refused and retried like any whole save.
          if (!this.foldOwed) return;
        } catch (err) {
          if (appends && needsFold(err)) {
            fold = true;
            continue;
          }
          // The tab took the clip's new key since: sent again under it, or not at all once
          // locked out.
          if (refusedUnderReplacedKey(state, err, from)) continue;
          // What the refusal brought, merged, says what to send again: no load needed.
          const round = { attempt, from, sent };
          if (!(await mergeAfterStale(state, loader.reloadHoldingQueue, err, round))) {
            throw new RefusalStands();
          }
        }
      }
    });
  }

  /**
   * One save of the whole text and state, `sent`: over the version it merged, folding the
   * updates the clip holds beyond its state, which the doc merged with it; or a create.
   */
  async sendWhole(sent: TextToSave, { keepalive }: { keepalive: boolean }) {
    const { state, slug } = this.session;
    const existing = state.clip;
    // Shown on screen, and saved once an edit makes it fit.
    assertTextFits(sent.text);
    // A change to the clip that exists names it: one the doc took.
    const base = existing ? clipTakenBase(sent) : null;
    // A create sets the clip's key, which brings its key check.
    const sealed = await sealForClip(state, sent, { keyCheck: !existing });
    const { content, state: sentState, expectSalt } = sealed;
    const { burn } = this.session.inTab;
    if (!existing) burn.noteCreateSent();
    const res = await this.sendAsFlight(
      sent,
      (saveId) =>
        base
          ? api.saveText(slug, wholeSaveBody(sealed, base, { saveId, expectSalt }), { keepalive })
          : api.saveText(
              slug,
              { ...createBody(sealed, { burnAfterRead: burn.forNewClip }), saveId },
              { keepalive },
            ),
      { keepsHistory: sentState !== undefined },
    );
    // An answer a newer version overtook (taken while it was on its way) changes nothing.
    if (!state.applySaved(res, { content, state: sentState ?? null })) return;
    this.recordSaved(sent, sealed, res.clip);
    if (existing) this.foldOwed = false;
    else state.setPhase({ kind: "ready" });
  }

  /** The text of the save in flight, if any. */
  get textInFlight(): string | null {
    return this.sending?.text ?? null;
  }

  /**
   * Runs `send`, a save of `sent` named `saveId`, as the save in flight: one sent beside it as
   * the page hides may go over the version it writes (`saveAlongside`), and words waiting on it to
   * be offered aren't once it lands. `keepsHistory`: it keeps the text's history, an append or a
   * whole save with its state.
   */
  async sendAsFlight<T>(
    sent: SaveBase & { text: string },
    send: (saveId: string) => Promise<T>,
    { keepsHistory }: { keepsHistory: boolean },
  ): Promise<T> {
    const flight: Flight = {
      text: sent.text,
      version: sent.version,
      createdAt: sent.createdAt,
      generation: sent.generation,
      id: randomUuid(),
      keepsHistory,
    };
    this.sending = flight;
    try {
      const res = await send(flight.id);
      this.session.words.withdraw(flight.text);
      return res;
    } finally {
      if (this.sending === flight) this.sending = null;
    }
  }

  /**
   * Sends the text at once beside the save in flight, with keepalive, for a page that may be
   * frozen before that save returns: over the same version, accepted when that save alone wrote
   * since (`besideSaveId`). An append when it deletes nothing the server holds, else the whole
   * text and state; one without its state isn't sent, as its answer would regrow the doc outside
   * the session's queue. Its answer is recorded like any save's: one a newer answer overtook
   * changes nothing. Words it couldn't send wait in the tab's draft (`DraftKeeper`).
   */
  async saveAlongside() {
    const { state, slug, appender } = this.session;
    const { doc } = state;
    if (!state.clip || !textFitsSite(doc.text, siteLimits.get())) return;
    // Words the save in flight carries may be among those deleted since: only a fold drops them.
    const appends = !this.foldOwed && !doc.deletesBeyondKnown;
    const sent = appends ? doc.toAppend() : doc.toSave();
    const besideSaveId = besideSaveIdFor(this.sending, sent);
    const saveId = randomUuid();
    if ("update" in sent) {
      await appender.appendAlongside(sent, { saveId, besideSaveId });
      return;
    }
    const base = clipTakenBase(sent);
    const sealed = await sealForClip(state, sent);
    if (sealed.state === undefined) return;
    const { content, state: sentState, expectSalt } = sealed;
    const body = { ...wholeSaveBody(sealed, base, { saveId, expectSalt }), besideSaveId };
    const res = await api.saveText(slug, body, { keepalive: true });
    if (!state.applySaved(res, { content, state: sentState })) return;
    this.recordSaved(sent, sealed, res.clip);
    this.foldOwed = false;
  }
}
