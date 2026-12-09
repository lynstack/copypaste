import { DEFAULT_SITE_LIMITS, NO_FILES } from "@copypaste/core/limits";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { SiteSettingsResponse } from "./site-settings.ts";
import { TEST_SITE_LIMITS } from "../../cases/index.ts";

describe("SiteSettingsResponse", () => {
  it.each([
    DEFAULT_SITE_LIMITS,
    TEST_SITE_LIMITS,
    // A site with no file store, as its config tells it.
    { ...TEST_SITE_LIMITS, maxFiles: NO_FILES },
  ])("takes limits the config takes", (limits) => {
    expect(v.parse(SiteSettingsResponse, { limits })).toEqual({ limits });
  });

  it.each<[string, object, string]>([
    ["a default not offered", { defaultLifetime: 1 }, "defaultLifetime must be one of lifetimes"],
    ["files below none", { maxFiles: -1 }, "maxFiles must be a whole number 1–100"],
    ["text in part", { maxTextBytes: 1.5 }, "Invalid integer: Received 1.5"],
    [
      "a lifetime named",
      { lifetimes: ["15m"] },
      'Invalid type: Expected number but received "15m"',
    ],
  ])("refuses limits with %s", (_, over, problem) => {
    const result = v.safeParse(SiteSettingsResponse, {
      limits: { ...DEFAULT_SITE_LIMITS, ...over },
    });
    expect(result.success).toBe(false);
    expect(result.issues?.[0].message).toContain(problem);
  });
});
