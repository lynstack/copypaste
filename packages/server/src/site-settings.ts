import { SITE_SETTINGS_MAX_AGE_SECONDS, type SiteSettingsResponse } from "@copypaste/protocol/api";
import { handle, json } from "./http.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * What this site's clips may hold and how long they last, for its pages and the CLI. Names no
 * clip, so a cache may keep it a while.
 */
export const getSiteSettings = handle(async (deps: ServerDeps) => {
  const answer: SiteSettingsResponse = { limits: deps.siteLimits() };
  return json(answer, 200, {
    "Cache-Control": `public, max-age=${SITE_SETTINGS_MAX_AGE_SECONDS}`,
  });
});
