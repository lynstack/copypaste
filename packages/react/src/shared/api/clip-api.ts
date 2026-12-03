"use client";

import { createClipApi } from "@copypaste/client/api";
import { browserOwnerTokens } from "#/shared/auth";
import { apiPath } from "#/shared/config";
import { tabKeys } from "#/shared/crypto";
import { noteServerDate } from "#/shared/lib";
import { noteServerMayBeNewer } from "./app-version";
import { createSiteLimitsRecord } from "./site-limits";
import { putWithProgress } from "./upload-progress";

const client = createClipApi({
  url: apiPath,
  ownerTokens: browserOwnerTokens,
  // The proofs of the keys this tab proves for the clip: what every call about it sends.
  keyProofs: {
    get: (slug) =>
      tabKeys()
        .proven(slug)
        .map((key) => key.proof),
  },
  upload: putWithProgress,
  onAnswer: noteServerDate,
  onRefused: (code) => siteLimits.refusedWith(code),
  onOutOfStep: noteServerMayBeNewer,
});

/**
 * The page's clip API client: this browser's owner tokens, the proofs of the keys this tab holds,
 * its upload progress and clock; each refusal over a limit asks the limits again, and a response it
 * can't make out says the server may be newer.
 */
export const api = client;

/** This tab's record of the site's limits, which every page reads. */
export const siteLimits = createSiteLimitsRecord(
  async ({ fresh }) => (await api.siteSettings({ fresh })).limits,
);
