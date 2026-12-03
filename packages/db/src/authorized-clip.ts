import * as v from "valibot";

/**
 * The clip as a request was authorized against it: changes that depend on who may make them
 * apply only if `burn_after_read` is still this, and, for those that take it, its key
 * (`key_id`, null for an unencrypted clip, which a key's proof was checked against), reporting
 * "changed" otherwise.
 */
export type AuthorizedClip = { id: string; burn_after_read: boolean; key_id: string | null };

export const AuthorizedResult = v.picklist(["ok", "gone", "changed"]);
/**
 * Outcome of a change applied only to the clip as authorized: "gone" when no clip has the id or
 * it expired (`lock_live_clip`), "changed" when its `burn_after_read` or its key is no longer as
 * authorized.
 */
export type AuthorizedResult = v.InferOutput<typeof AuthorizedResult>;
