import { pathBelow } from "@copypaste/core/paths";
import {
  AT_HOST_ROOT,
  matchRoute,
  ROUTE_TABLE,
  type ApiRouteTemplate,
} from "./api-route-template.ts";
import type { createApiRoutes } from "./api-routes.ts";
import { json, type RouteParams } from "./http.ts";
import { inRouteSpan } from "./tracing.ts";

type ApiRoutes = ReturnType<typeof createApiRoutes>;
type AnyRoute = (req: Request, ctx: RouteParams<Record<string, string>>) => Promise<Response>;

export type ApiHandlerOptions = {
  /**
   * The path the API is mounted under, without a trailing slash: "" serves it at `/api/…`, and
   * "/paste" at `/paste/api/…`.
   */
  basePath?: string;
};

/** The methods a route responds to: its own, HEAD wherever GET is, and OPTIONS. */
function allowed(methods: Partial<Record<string, unknown>>): string {
  const own = Object.keys(methods);
  return [...own, ...(own.includes("GET") ? ["HEAD"] : []), "OPTIONS"].join(", ");
}

/**
 * One handler for every API route (`ROUTE_TABLE`) and every method, for a host to mount at its
 * API's path: each route below `basePath` (`pathBelow`), but those `AT_HOST_ROOT`, at the root
 * alone. 404 for a path no route has; for one it has, HEAD as GET without the body, OPTIONS
 * responded to with the methods allowed, and 405 naming them for any other it doesn't take. Each
 * request a route runs is a span named by the route's template (`inRouteSpan`).
 */
export function createApiHandler(routes: ApiRoutes, { basePath = "" }: ApiHandlerOptions = {}) {
  return async (req: Request): Promise<Response> => {
    const { pathname } = new URL(req.url);
    const below = pathBelow(pathname, basePath);
    for (const template of Object.keys(ROUTE_TABLE) as ApiRouteTemplate[]) {
      const path = AT_HOST_ROOT.has(template) ? pathname : below;
      const params = path === null ? null : matchRoute(template, path);
      if (!params) continue;
      const methods: Partial<Record<string, keyof ApiRoutes>> = ROUTE_TABLE[template];
      if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: { Allow: allowed(methods) } });
      }
      const name = methods[req.method === "HEAD" ? "GET" : req.method];
      if (!name) {
        return json({ error: "Method not allowed" }, 405, { Allow: allowed(methods) });
      }
      // Each route takes the params its template names, which `matchRoute` just read.
      const route = routes[name] as AnyRoute;
      const res = await inRouteSpan(req.method, template, () =>
        route(req, { params: Promise.resolve(params), route: template }),
      );
      return req.method === "HEAD" ? new Response(null, res) : res;
    }
    return json({ error: "Not found" }, 404);
  };
}
