import type { AppConfig } from "@copypaste/host/config";
import type { LogInputs } from "@copypaste/host/log";
import { createApiHandler, createApiRoutes, type ServerDeps } from "@copypaste/server/api";
import { after, connection } from "next/server";

/** The API's dependencies on `config`, its work after a response run by Next.js's `after`. */
export function apiDeps(config: AppConfig): ServerDeps {
  return {
    ...config.api,
    storage: config.storage,
    // LogInputs extends the API's own, so each of its events takes the input it takes there.
    log: (event, input) => config.log(event, input as LogInputs[typeof event]),
    after,
  };
}

/**
 * Every API route (`ROUTE_TABLE`) on `config`, as Next.js serves a route: below the path the app
 * is mounted under, which the request's URL still names when a rewrite sent it here. The version
 * and live sync's settings are routes of their own (`createAppVersion`, `createLiveSync`).
 */
export function createNextApi(config: AppConfig) {
  const routes = createApiRoutes(apiDeps(config));
  // `connection()` first, outside the API's own handling of errors: Next.js stops prerendering
  // by throwing.
  return async function handleApi(req: Request): Promise<Response> {
    await connection();
    return createApiHandler(routes, { basePath: config.client().basePath })(req);
  };
}
