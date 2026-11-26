import type { RefusableAction } from "@copypaste/core/access";
import type { ClipWithoutText } from "@copypaste/db/rows";
import type { ClipRef } from "@copypaste/protocol/api";
import { assertCan } from "./clip-access.ts";
import { requireClip } from "./clip-ref.ts";
import { refused } from "./http.ts";
import { isOwner } from "./owner-token.ts";
import type { ServerDeps } from "./server-deps.ts";

/** How often a change that lost a race is checked and tried again before answering "busy". */
export const MAX_CHANGE_ATTEMPTS = 3;

/** What a change answers when the clip moved from what it was conditional on. */
export const CHANGED = "changed";

/**
 * Makes `change` on `first`, and while it answers `CHANGED`, on the clip `reread` loads, which it
 * checks again: up to `MAX_CHANGE_ATTEMPTS` tries in all, then refused as "busy". Answers the
 * change's outcome and the clip it was made on.
 */
export async function changeUntilSettled<C, R>(
  first: C,
  reread: () => Promise<C>,
  change: (clip: C) => Promise<R | typeof CHANGED>,
): Promise<{ outcome: Exclude<R, typeof CHANGED>; clip: C }> {
  let clip = first;
  for (let attempt = 0; attempt < MAX_CHANGE_ATTEMPTS; attempt++) {
    if (attempt > 0) clip = await reread();
    const outcome = await change(clip);
    if (outcome !== CHANGED) return { outcome: outcome as Exclude<R, typeof CHANGED>, clip };
  }
  throw refused("busy");
}

/**
 * Makes a change the request is authorized for, as `action`, on the clip as just read without its
 * text, which must be the one `ref` names (`requireClip`). `change` reports "changed" when the
 * clip moved from what it was conditional on: the `burn_after_read` the authorization depended
 * on, or for some changes its version. Then the clip is read and authorized again
 * (`changeUntilSettled`). Answers the change's outcome and the clip it was made on.
 */
export async function changeFreshClip<R>(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  action: RefusableAction,
  change: (clip: ClipWithoutText) => Promise<R | typeof CHANGED>,
): Promise<{ outcome: Exclude<R, typeof CHANGED>; clip: ClipWithoutText }> {
  const read = () => requireClip(deps, ref);
  return changeUntilSettled(await read(), read, (clip) => {
    assertCan(action, clip, isOwner(clip, req));
    return change(clip);
  });
}
