import { api, ApiError } from "#/shared/api";
import { CREATED_ELSEWHERE, FILES_CREATED_ELSEWHERE } from "./save-errors";
import { sealWithoutKeptBack } from "./text-sealing";
import { createBody } from "./whole-save";
import type { ClipSession } from "../session/clip-session";

/**
 * Makes sure the clip exists without saving the text on screen, so files can be attached while
 * that text can't be saved. A clip not created yet is created empty, only while the name is
 * free: "taken" when another device created it first, which then opens, saying the files
 * weren't attached, with these words offered to copy when there are any; "failed", saying
 * nothing, when the create is refused otherwise or gets no answer.
 */
export async function createEmptyClip(session: ClipSession): Promise<"ready" | "taken" | "failed"> {
  const { state, slug, loader, words } = session;
  let result: "ready" | "taken" | "failed" = "failed";
  await state.serialize(async () => {
    // Created meanwhile, by this tab or loaded from another device.
    if (state.clip) {
      result = "ready";
      return;
    }
    try {
      // The empty text this doc started from, so its words still merge into the clip.
      const empty = state.doc.emptyStart();
      // It holds no words, so it may go in plain while encryption is being turned on.
      const sealed = await sealWithoutKeptBack(state.sourcedKey, empty, { keyCheck: true });
      const { content, state: sentState } = sealed;
      const { burn } = session.inTab;
      const body = createBody(sealed, { burnAfterRead: burn.forNewClip });
      burn.noteCreateSent();
      const res = await api.saveText(slug, { ...body, createOnly: true });
      result = "ready";
      if (!state.applySaved(res, { content, state: sentState ?? null })) return;
      state.doc.markSaved(empty, res.clip);
      state.setPhase({ kind: "ready" });
    } catch (err) {
      // Any other refusal leaves the clip uncreated ("failed"), which the caller says.
      if (!(err instanceof ApiError && err.code === "nameTaken")) return;
      result = "taken";
      // One notice for the refusal: the offer of the words names the files too, though a load
      // that found the clip first offered them for the text alone.
      const offered =
        (await loader.openCreatedElsewhere(FILES_CREATED_ELSEWHERE, () => {})) ||
        words.restate(CREATED_ELSEWHERE, FILES_CREATED_ELSEWHERE);
      if (!offered) state.notify((m) => m.clip.notice.filesCreatedElsewhere);
    }
  });
  return result;
}
