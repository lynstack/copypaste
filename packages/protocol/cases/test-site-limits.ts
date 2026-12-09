import { siteLimitsProblems, type SiteLimits } from "@copypaste/core/limits";

/**
 * The limits a test's site sets: each unlike its default (`DEFAULT_SITE_LIMITS`), so a test that
 * passes on a default built in, instead of the site's, fails; the links of each kind unlike the
 * other's, so one that reads the other kind's fails too.
 */
export const TEST_SITE_LIMITS: SiteLimits = {
  maxTextBytes: 8 * 1024,
  maxFileBytes: 2 * 1024 * 1024,
  maxFiles: 3,
  lifetimes: [30, 120, 2 * 24 * 60, null],
  defaultLifetime: 120,
  keptWhileUsedDays: 3,
  fileLifetimeDays: 2,
  maxLiveDevices: 4,
  maxReadLinks: 2,
  maxWriteLinks: 3,
};

const problems = siteLimitsProblems(TEST_SITE_LIMITS);
if (problems.length > 0) throw new Error(`TEST_SITE_LIMITS: ${problems.join("; ")}`);
