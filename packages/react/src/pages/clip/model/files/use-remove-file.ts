"use client";

import { api, ApiError, sendUntilAnswered } from "#/shared/api";
import type { ClipSession } from "../session/clip-session";

/**
 * Removes a file of the clip shown, going again while the answer may be lost
 * (`sendUntilAnswered`): a copy that finds the file gone after a lost answer found it removed by
 * the first, so the clip is loaded. Resolves whether it succeeded, a failure said on the page
 * (`ClipActions.act`); false, sending nothing, while no clip shows.
 */
export function useRemoveFile(session: ClipSession) {
  const { state, actions, loader } = session;
  return (fileId: string) => {
    // Files show only on a clip that exists.
    const shown = session.clipShown;
    if (!shown) return Promise.resolve(false);
    const dropShown = () => state.updateFiles((prev) => prev.filter((f) => f.id !== fileId));
    return actions.act(async () => {
      let answerLost = false;
      try {
        const { clip } = await sendUntilAnswered(() => api.removeFile(shown, fileId), {
          retrying: (waiting) => void (answerLost ||= waiting),
        });
        await state.serialize(async () => {
          dropShown();
          state.advanceIfNextVersion(clip);
        });
      } catch (err) {
        if (!(answerLost && err instanceof ApiError && err.code === "fileNotFound")) throw err;
        await state.serialize(async () => dropShown());
        void loader.reload();
      }
    });
  };
}
