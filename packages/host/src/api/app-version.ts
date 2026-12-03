import type { AppVersion } from "@copypaste/protocol/api";
import type { SiteConfig } from "../config";

/**
 * GET /api/version on `config`: the deployment this build is. It reads nothing from the request,
 * so a framework may prerender its response at build, and a CDN serve it without running the
 * route.
 */
export function createAppVersion(config: SiteConfig) {
  return function getAppVersion(): Response {
    return Response.json({ version: config.site.deploymentId() } satisfies AppVersion);
  };
}
