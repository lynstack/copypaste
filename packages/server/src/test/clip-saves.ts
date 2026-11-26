import type { SiteLimits } from "@copypaste/core/limits";
import { callRoute } from "./clip-fixtures.ts";
import { testDeps } from "./test-deps.ts";

/**
 * Sends a save of the clip at "my-clip" as the page does (`PUT /api/clip`). The route is
 * loaded on the first call, so the calling test file's mocks apply to it. The site's limits are
 * `TEST_SITE_LIMITS` unless `limits` are given.
 */
export async function putClip(
  body: unknown,
  { limits, ...init }: { ownerToken?: string; headers?: HeadersInit; limits?: SiteLimits } = {},
): Promise<Response> {
  const { saveClip } = await import("../clip-save.ts");
  const deps = testDeps(limits ? { siteLimits: () => limits } : {});
  return callRoute(saveClip(deps), { slug: "my-clip" }, { method: "PUT", body, ...init });
}
