import { keptWhileUsedRenewBelowMinutes } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { one, setupMigratedDb } from "./test-db.ts";

setupMigratedDb();

const KEPT_DAYS = TEST_SITE_LIMITS.keptWhileUsedDays;
/** The test site's renewal threshold: 2 days of its 3-day window. */
const RENEW_BELOW_DAYS = keptWhileUsedRenewBelowMinutes(KEPT_DAYS) / (24 * 60);

describe("kept_while_used_is_due", () => {
  it.each([
    { expires: "now() + interval '1 day'", days: KEPT_DAYS, due: true },
    { expires: `now() + interval '${RENEW_BELOW_DAYS} days'`, days: KEPT_DAYS, due: false },
    { expires: "now() - interval '1 second'", days: KEPT_DAYS, due: true },
    { expires: "null", days: KEPT_DAYS, due: false },
    { expires: "now() + interval '1 day'", days: null, due: false },
  ])("is $due for an expiry of $expires kept $days days", async ({ expires, days, due }) => {
    const { is_due } = await one<{ is_due: boolean }>(
      `select copypaste.kept_while_used_is_due(${expires}, $1::int) as is_due`,
      [days],
    );
    expect(is_due).toBe(due);
  });
});
