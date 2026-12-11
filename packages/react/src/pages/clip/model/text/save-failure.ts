import { ApiError, OUT_OF_ROOM, siteLimits } from "#/shared/api";
import type { Message } from "#/shared/i18n";
import { errorMessage } from "#/shared/lib";
import type { SaveFailure } from "./autosave";
import {
  ENCRYPTION_CHANGED,
  EncryptionChanged,
  EncryptionPending,
  NoClipTaken,
  RefusalStands,
  TextNotShown,
  TextTooLarge,
  refusedForItsKey,
} from "./save-errors";
import type { ClipSession } from "../session/clip-session";

/**
 * What a failed save means for the text, and what autosave does next: retry, at once, after
 * `retryAfterMs` or once `after` settles; hold it (text too large, or that the site has no room
 * for now, `OUT_OF_ROOM`); or stop. On the way it may say why, offer the text to copy, reload the
 * clip or end the session where the failure says the clip is gone.
 */
export function handleSaveFailure(session: ClipSession, err: unknown): SaveFailure {
  const { state, autosave, loader, words } = session;
  // Over a limit the tab didn't know yet, the server refuses it as the tab itself would.
  if (err instanceof TextTooLarge || (err instanceof ApiError && err.code === "tooLarge")) {
    // Held while the editor is open, so closing it later still offers the text.
    if (!autosave.isClosed()) return "hold";
    words.rescueUnsaved(tooLargeWords(err));
    return "stop";
  }
  if (err instanceof ApiError && err.code !== null && OUT_OF_ROOM.has(err.code)) {
    const refusal = errorMessage(err);
    // Held, as text too large is: unsaved until an edit, Retry or the editor closing sends it.
    if (!autosave.isClosed()) {
      state.notify(refusal);
      return "hold";
    }
    words.rescueUnsaved((m) => m.clip.unsaved.refused(refusal(m)));
    return "stop";
  }
  if (err instanceof ApiError && err.clipGone) {
    const reason: Message = (m) => m.clip.unsaved.gone;
    // An open editor keeps the text on screen.
    if (autosave.isClosed()) words.rescueUnsaved(reason);
    session.end(reason);
    return "stop";
  }
  // Offered to copy as the page stopped showing the text: nothing is sent for it.
  if (err instanceof TextNotShown) return "stop";
  if (err instanceof EncryptionPending) {
    // Retried once it may, under the key the tab gave the clip once taken.
    return { after: state.encryption.untilPlainMayLeave() };
  }
  if (err instanceof RefusalStands) {
    // A clip the refetch sealed, locked or ended has offered the text already; one it
    // couldn't reach (offline, a server error) is fetched and merged again later.
    return state.textWritable ? "retry" : "stop";
  }
  if (err instanceof EncryptionChanged || refusedForItsKey(err)) {
    if (!state.showsClip) {
      void loader.openCreatedElsewhere(ENCRYPTION_CHANGED, () => {});
      return "stop";
    }
    words.rescueUnsaved(ENCRYPTION_CHANGED);
    void loader.reload();
    return "stop";
  }
  if (err instanceof NoClipTaken) {
    // The load gives the doc the clip, which the save then names.
    void loader.reload();
    return "retry";
  }
  if (err instanceof ApiError && err.clipMovedOn) {
    // Stale after the merges one save makes, the name taken, or a database refusal the API
    // doesn't name: learn the clip's state, then try again. Stale rounds follow changes elsewhere
    // and end with them.
    void loader.reload();
    return "retry";
  }
  if (!(err instanceof ApiError)) return "retry";
  if (!err.transient) {
    // Denied an edit: the clip turned burn-after-read, which only a refetch shows (sealed,
    // offering the text) when no broadcast said so.
    if (err.code === "deniedEdit") void loader.reload();
    const refusal = errorMessage(err);
    const reason: Message = (m) => m.clip.unsaved.refused(refusal(m));
    if (!state.showsClip) {
      void loader.openCreatedElsewhere(reason, () => state.notify(refusal));
    } else if (autosave.isClosed()) words.rescueUnsaved(reason);
    else state.notify(refusal);
    return "stop";
  }
  return err.retryAfterMs === null ? "retry" : { retryAfterMs: err.retryAfterMs };
}

/** Why text too large went unsaved: over the limit it was checked against, else as refused. */
function tooLargeWords(err: TextTooLarge | ApiError): Message {
  // A refusal has asked the limits again by now; the record holds them once they came.
  const maxBytes = err instanceof TextTooLarge ? err.maxBytes : siteLimits.get()?.maxTextBytes;
  if (maxBytes !== undefined) return (m) => m.clip.unsaved.tooLarge(maxBytes);
  return (m) => m.clip.unsaved.refused(m.api.refusals.tooLarge);
}
