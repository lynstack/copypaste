import { siteLimitsProblems, type SiteLimits } from "@copypaste/core/limits";

/**
 * The limits a test's site sets: each unlike its default (`DEFAULT_SITE_LIMITS`), so a test that
 * passes on a default built in, instead of the site's, fails.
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
  maxLinksPerKind: 2,
};

const problems = siteLimitsProblems(TEST_SITE_LIMITS);
if (problems.length > 0) throw new Error(`TEST_SITE_LIMITS: ${problems.join("; ")}`);
