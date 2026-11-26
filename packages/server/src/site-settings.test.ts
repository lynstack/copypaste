import { SiteSettingsResponse } from "@copypaste/protocol/api";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { createApiRoutes } from "./api-routes.ts";
import { testDeps } from "./test/test-deps.ts";

const ROUTE = { params: Promise.resolve({}), route: "/api/settings" };
const get = (deps = testDeps()) =>
  createApiRoutes(deps).getSiteSettings(new Request("http://x/api/settings"), ROUTE);

describe("GET /api/settings", () => {
  it("tells the site's limits, which a cache may keep a minute", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(v.parse(SiteSettingsResponse, await res.json())).toEqual({ limits: TEST_SITE_LIMITS });
  });

  it("fails, logged, while a limit is malformed", async () => {
    const log = vi.fn();
    const deps = testDeps({
      log,
      siteLimits: () => {
        throw new Error("CLIP_MAX_FILES must be a whole number from 1 to 100");
      },
    });
    const res = await get(deps);
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "Internal server error" });
    expect(log).toHaveBeenCalledExactlyOnceWith("api_error", {
      error: expect.any(Error),
      request: { method: "GET", route: "/api/settings", id: null },
    });
  });
});
