import { api, ApiError } from "#/shared/api";
import { CREATED_ELSEWHERE, FILES_CREATED_ELSEWHERE } from "./save-errors";
import { sealWithoutKeptBack } from "./text-sealing";
import { createBody } from "./whole-save";
import type { ClipSession } from "../session/clip-session";

/**
 * Makes sure the clip exists without saving the text on screen, so files can be attached while
 * that text can't be saved. A clip not created yet is created empty, only while the name is
 * free: "taken" when another device created it first, which then opens, saying the files
 * weren't attached, with that text offered to copy when there is any; "failed", saying
 * nothing, when the create is refused otherwise or gets no response.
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
      // The empty text this doc started from, so its text still merges into the clip.
      const empty = state.doc.emptyStart();
      // It holds no text, so it may be sent unencrypted while encryption is being turned on.
      const sealed = await sealWithoutKeptBack(state.heldKey, empty);
      const { content, state: sentState } = sealed;
      const { burn } = session.inTab;
      const body = await createBody(sealed, { burnAfterRead: burn.forNewClip });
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
      // One notice for the refusal: the offer of the rescued text names the files too, though a
      // load that found the clip first offered it for the text alone.
      const offered =
        (await loader.openCreatedElsewhere(FILES_CREATED_ELSEWHERE, () => {})) ||
        words.restate(CREATED_ELSEWHERE, FILES_CREATED_ELSEWHERE);
      if (!offered) state.notify((m) => m.clip.notice.filesCreatedElsewhere);
    }
  });
  return result;
}
