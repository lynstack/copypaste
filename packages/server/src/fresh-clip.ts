import type { RefusableAction, Requester } from "@copypaste/core/access";
import type { ClipWithoutText } from "@copypaste/db/rows";
import type { ClipRef } from "@copypaste/protocol/api";
import { assertCan, requesterOf } from "./clip-access.ts";
import { requireClip } from "./clip-ref.ts";
import { refused } from "./http.ts";
import type { ServerDeps } from "./server-deps.ts";

/** How often a change that lost a race is checked and tried again before refusing as "busy". */
export const MAX_CHANGE_ATTEMPTS = 3;

/** What a change returns when the clip moved from what it was conditional on. */
export const CHANGED = "changed";

/**
 * Makes `change` on `first`, and while it returns `CHANGED`, on the clip `reread` loads, which it
 * checks again: up to `MAX_CHANGE_ATTEMPTS` tries in all, then refused as "busy". Returns the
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
 * text, which must be the one `ref` names (`requireClip`), by the requester `req` is to it
 * (`requesterOf`), which `change` is given too. `change` reports "changed" when the clip moved
 * from what it was conditional on: the `burn_after_read` and, for the writes that take it, the
 * key (`key_id`) the authorization depended on, or for some changes its version. Then the clip
 * is read and authorized again (`changeUntilSettled`). Returns the change's outcome and the clip
 * it was made on.
 */
export async function changeFreshClip<R>(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  action: RefusableAction,
  change: (clip: ClipWithoutText, requester: Requester) => Promise<R | typeof CHANGED>,
): Promise<{ outcome: Exclude<R, typeof CHANGED>; clip: ClipWithoutText }> {
  const read = () => requireClip(deps, req, ref);
  return changeUntilSettled(await read(), read, (clip) => {
    const requester = requesterOf(clip, req);
    assertCan(action, clip, requester);
    return change(clip, requester);
  });
}
