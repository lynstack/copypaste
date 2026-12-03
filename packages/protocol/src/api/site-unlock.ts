import { SITE_UNLOCK_PATH as UNLOCK_PATH } from "@copypaste/core/paths";
import * as v from "valibot";

/** `SITE_UNLOCK_PATH` of `@copypaste/core/limits`, beside the contract it responds with. */
export const SITE_UNLOCK_PATH = UNLOCK_PATH;

/**
 * The header a client that isn't a browser sends its pass in, where a browser sends the unlock
 * cookie; the proxy takes either.
 */
export const SITE_PASS_HEADER = "x-site-pass";

/** Body of `POST /api/site-unlock`. */
export const SiteUnlockRequest = v.object({
  password: v.pipe(v.string(), v.nonEmpty("password is required")),
});
export type SiteUnlockRequest = v.InferOutput<typeof SiteUnlockRequest>;

/**
 * Answer of `POST /api/site-unlock` to the right password: the pass to send in `SITE_PASS_HEADER`,
 * or `locked: false` when the site has no password. A wrong one is refused (`sitePasswordWrong`).
 */
export const SiteUnlockResponse = v.variant("locked", [
  v.object({ locked: v.literal(false) }),
  v.object({ locked: v.literal(true), pass: v.pipe(v.string(), v.nonEmpty()) }),
]);
export type SiteUnlockResponse = v.InferOutput<typeof SiteUnlockResponse>;
