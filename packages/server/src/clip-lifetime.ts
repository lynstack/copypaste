import type { SiteLimits } from "@copypaste/core/limits";
import type { ExpiryChange } from "@copypaste/db/queries";

/**
 * The change that gives a clip `expiresAt`, or with none keeps it while in use for the site's
 * current `keptWhileUsedDays`, which the clip keeps while it is kept so.
 */
export const lifetimeChange = (expiresAt: string | null, limits: SiteLimits): ExpiryChange =>
  expiresAt === null
    ? { expires_at: null, kept_days: limits.keptWhileUsedDays }
    : { expires_at: expiresAt };
