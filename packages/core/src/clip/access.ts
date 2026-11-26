import type { RefusalCode } from "./refusal.ts";

/**
 * Anyone with the link may use a normal clip; the creator may do everything. Some settings are
 * creator-only, and the rest may not touch a burn-after-read clip until revealing (deleting) it.
 */
export type ClipAction =
  | "edit"
  | "extend"
  | "delete"
  | "attachFiles"
  | "readText"
  | "readFiles"
  | "liveSync"
  | "changeBurn"
  | "changeEncryption"
  | "changeLifetime";

/** An action a route refuses: reading the text never is, the clip comes back sealed instead. */
export type RefusableAction = Exclude<ClipAction, "readText">;

/** The code a route refuses each action with when `canDo` denies it. */
export const DENIED_CODE: Readonly<Record<RefusableAction, RefusalCode>> = {
  edit: "deniedEdit",
  extend: "deniedExtend",
  delete: "deniedDelete",
  attachFiles: "deniedAttachFiles",
  readFiles: "deniedReadFiles",
  liveSync: "deniedLiveSync",
  changeBurn: "deniedChangeBurn",
  changeEncryption: "deniedChangeEncryption",
  changeLifetime: "deniedChangeLifetime",
};

/** On a name with no clip yet, anyone may wait on its channel to see the clip once created. */
const OPEN_WITHOUT_CLIP: ReadonlySet<ClipAction> = new Set(["liveSync"]);

const CREATOR_ONLY: ReadonlySet<ClipAction> = new Set([
  "changeBurn",
  "changeEncryption",
  "changeLifetime",
]);

/** `clip` is null when the name has no active clip; `owner`: the requester is its creator. */
export function canDo(
  action: ClipAction,
  clip: { burnAfterRead: boolean } | null,
  owner: boolean,
): boolean {
  if (!clip) return OPEN_WITHOUT_CLIP.has(action);
  if (owner) return true;
  if (CREATOR_ONLY.has(action)) return false;
  return !clip.burnAfterRead;
}
