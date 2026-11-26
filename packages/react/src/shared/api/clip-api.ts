"use client";

import { createClipApi } from "@copypaste/client/api";
import { browserOwnerTokens } from "#/shared/auth";
import { apiPath } from "#/shared/config";
import { noteServerDate } from "#/shared/lib";
import { noteServerMayBeNewer } from "./app-version";
import { createSiteLimitsRecord } from "./site-limits";
import { putWithProgress } from "./upload-progress";

/**
 * The page's clip API client: this browser's owner tokens, its upload progress and clock; each
 * refusal over a limit asks the limits again, and an answer it can't make out says the server
 * may be newer.
 */
export const api = createClipApi({
  url: apiPath,
  ownerTokens: browserOwnerTokens,
  upload: putWithProgress,
  onAnswer: noteServerDate,
  onRefused: (code) => siteLimits.refusedWith(code),
  onOutOfStep: noteServerMayBeNewer,
});

/** This tab's record of the site's limits, which every page reads. */
export const siteLimits = createSiteLimitsRecord(
  async ({ fresh }) => (await api.siteSettings({ fresh })).limits,
);
