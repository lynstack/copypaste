"use client";

import { api, ApiError, sendUntilAnswered } from "#/shared/api";
import type { ClipSession } from "../session/clip-session";

/**
 * Removes a file of the clip shown, retried while its response may be lost or the server turns
 * it away for now (`sendUntilAnswered`). A retry that finds the file gone drops it and loads the
 * clip: an earlier request of it removed the file, or another device did. Resolves whether it
 * succeeded, a failure said on the page (`ClipActions.act`); false, sending nothing, while no clip
 * shows.
 */
export function useRemoveFile(session: ClipSession) {
  const { state, actions, loader } = session;
  return (fileId: string) => {
    // Files show only on a clip that exists.
    const shown = session.clipShown;
    if (!shown) return Promise.resolve(false);
    const dropShown = () => state.updateFiles((prev) => prev.filter((f) => f.id !== fileId));
    return actions.act(async () => {
      let retried = false;
      try {
        const { clip } = await sendUntilAnswered(() => api.removeFile(shown, fileId), {
          retrying: (waiting) => void (retried ||= waiting),
        });
        await state.serialize(async () => {
          dropShown();
          state.advanceIfNextVersion(clip);
        });
      } catch (err) {
        if (!(retried && err instanceof ApiError && err.code === "fileNotFound")) throw err;
        await state.serialize(async () => dropShown());
        void loader.reload();
      }
    });
  };
}
