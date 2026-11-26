import { canDo, DENIED_CODE, type ClipAction, type RefusableAction } from "@copypaste/core/access";
import type { ClipRow } from "@copypaste/db/rows";
import { refused } from "./http.ts";

type ClipKind = Pick<ClipRow, "burn_after_read">;

function canDoTo(action: ClipAction, clip: ClipKind | null, owner: boolean) {
  return canDo(action, clip && { burnAfterRead: clip.burn_after_read }, owner);
}

/**
 * Throws the action's 403 refusal unless `canDo` allows it. `clip` is null when the name has no
 * active clip; `owner`: the request carries its owner token.
 */
export function assertCan(action: RefusableAction, clip: ClipKind | null, owner: boolean): void {
  if (!canDoTo(action, clip, owner)) throw refused(DENIED_CODE[action]);
}

/**
 * Whether the requester may read the clip's text without revealing it: which burns a
 * burn-after-read clip for anyone but its creator.
 */
export function canReadText(clip: ClipKind, owner: boolean) {
  return canDoTo("readText", clip, owner);
}
