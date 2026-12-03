import type { RefusalCode } from "@copypaste/core/refusals";
import { SITE_PASS_HEADER } from "@copypaste/protocol/api";
import type { Sent } from "./api-sender.ts";

/** The refusal of a call whose pass the site doesn't take. */
const SITE_LOCKED: RefusalCode = "siteLocked";

/**
 * A pass through a locked site's password, for a client that can't hold the browser's unlock
 * cookie (the CLI): sent in `SITE_PASS_HEADER` on every call to the API.
 */
export type SitePass = {
  /** The pass held for the site; null for none. */
  held(): string | null;
  /**
   * A new pass, once the site refused the one held (`siteLocked`): gets the password, trades it
   * with `unlock` and keeps what it returns. `unlock` throws an ApiError `sitePasswordWrong` for a
   * wrong one, and returns null for a site with no password. Null leaves the refusal standing.
   */
  renew(unlock: (password: string) => Promise<string | null>): Promise<string | null>;
};

/**
 * Sends each call through a site's lock: `attempt` with the pass held, then once more when the
 * site refuses it (`siteLocked`) with the pass another call got meanwhile, else one `renew` gets,
 * one renewal at a time however many calls are refused together. Without a new pass, the
 * refusal is the response.
 */
export function passingSiteLock(
  sitePass: SitePass,
  unlock: (password: string) => Promise<string | null>,
) {
  let renewal: Promise<string | null> | null = null;
  const renewed = () =>
    (renewal ??= sitePass.renew(unlock).finally(() => {
      renewal = null;
    }));

  return async (attempt: (pass: string | null) => Promise<Sent>): Promise<Sent> => {
    const sentWith = sitePass.held();
    const first = await attempt(sentWith);
    if (first.res.ok || first.body.code !== SITE_LOCKED) return first;
    const held = sitePass.held();
    const pass = held !== null && held !== sentWith ? held : await renewed();
    return pass === null ? first : attempt(pass);
  };
}

/** `init` carrying a locked site's `pass`, when there is one. */
export function withPass(init: RequestInit, pass: string | null): RequestInit {
  if (pass === null) return init;
  const headers = new Headers(init.headers);
  headers.set(SITE_PASS_HEADER, pass);
  return { ...init, headers };
}
