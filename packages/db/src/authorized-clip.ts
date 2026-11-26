import * as v from "valibot";

/**
 * The clip as a request was authorized against it: changes that depend on who may make them
 * apply only if `burn_after_read` is still this, and report "changed" otherwise.
 */
export type AuthorizedClip = { id: string; burn_after_read: boolean };

export const AuthorizedResult = v.picklist(["ok", "gone", "changed"]);
/**
 * Outcome of a change applied only to the clip as authorized: "gone" when no clip has the id or
 * it expired (`lock_live_clip`), "changed" when its `burn_after_read` is no longer as authorized.
 */
export type AuthorizedResult = v.InferOutput<typeof AuthorizedResult>;
