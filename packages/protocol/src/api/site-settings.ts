import { siteLimitsProblems, type SiteLimits as Limits } from "@copypaste/core/limits";
import { API_PATHS } from "@copypaste/core/paths";
import * as v from "valibot";

const count = v.pipe(v.number(), v.integer());
const lifetime = v.nullable(count);

/** A site's limits as the server tells them, checked as the config checks them. */
export const SiteLimits = v.pipe(
  v.object({
    maxTextBytes: count,
    maxFileBytes: count,
    maxFiles: count,
    lifetimes: v.pipe(v.array(lifetime), v.readonly()),
    defaultLifetime: lifetime,
    keptWhileUsedDays: count,
    fileLifetimeDays: count,
    maxLiveDevices: count,
    maxReadLinks: count,
    maxWriteLinks: count,
  }),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return;
    for (const message of siteLimitsProblems(dataset.value)) addIssue({ message });
  }),
) satisfies v.GenericSchema<unknown, Limits>;

/** Where a client asks what this site's clips may hold and how long they last. */
export const SITE_SETTINGS_PATH = API_PATHS.settings;

/**
 * How long an HTTP cache may keep the response. A page's tab keeps the limits it was told until a
 * refusal over one (`LIMIT_REFUSALS`) has it ask again, past any cache, or it reloads.
 */
export const SITE_SETTINGS_MAX_AGE_SECONDS = 60;

/** Body of `GET /api/settings`. */
export const SiteSettingsResponse = v.object({ limits: SiteLimits });
export type SiteSettingsResponse = v.InferOutput<typeof SiteSettingsResponse>;
