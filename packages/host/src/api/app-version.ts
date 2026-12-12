import type { AppVersion } from "@copypaste/protocol/api";
import type { SiteConfig } from "../config";
import { RELEASE } from "../release";

/**
 * GET /api/version on `config`: the deployment this build is, and the release its code is at
 * (`RELEASE`). It reads nothing from the request, so a framework may prerender its response at
 * build, and a CDN serve it without running the route.
 */
export function createAppVersion(config: SiteConfig) {
  return function getAppVersion(): Response {
    return Response.json({
      version: config.site.deploymentId(),
      release: RELEASE,
    } satisfies AppVersion);
  };
}
