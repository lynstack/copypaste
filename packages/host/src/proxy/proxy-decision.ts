import { REQUEST_ID_HEADER, requestIdFor } from "../log";
import { pathOwner } from "./app-paths";
import { appSecurityHeaders } from "./security-headers";
import { siteLock } from "./site-lock";
import type { ShellConfig } from "../config";

/**
 * What the app's proxy does with a request (`decideProxy`), for a framework's adapter to carry
 * out:
 * - `host`: the path is the host's own (`pathOwner`); the host's proxy, if any, decides;
 * - `answer`: `response` is the request's response; the app is never reached;
 * - `pass`: on to the app, with `requestHeaders` in place of the request's, and `responseHeaders`
 *   added to the app's response.
 */
export type ProxyDecision =
  | { kind: "host" }
  | { kind: "answer"; response: Response }
  | { kind: "pass"; requestHeaders: Headers; responseHeaders: Record<string, string> };

/**
 * Decides every request, static files included. A path below the base path spelled in another
 * case it redirects (308) to the base path's own. Any other of the app's it names with an ID that
 * its log lines and its response carry. A route the app's paths are rewritten to, asked for
 * directly, gets a 404; the rest the site lock (`siteLock`), then the security headers.
 */
export async function decideProxy(config: ShellConfig, request: Request): Promise<ProxyDecision> {
  const { basePath } = config.client();
  const url = new URL(request.url);
  const place = pathOwner(url.pathname, basePath);
  if (place.owner === "host") return { kind: "host" };
  // The unlock cookie's path matches case, as browsers compare it: one spelling of the app's.
  const spelledAsMounted = place.owner !== "app" || basePath + place.below === url.pathname;
  if (!spelledAsMounted) {
    url.pathname = basePath + place.below;
    return {
      kind: "answer",
      response: new Response(null, { status: 308, headers: { Location: url.href } }),
    };
  }

  const requestId = requestIdFor(request.headers);
  const appHeaders = () => appSecurityHeaders(config, process.env.NODE_ENV === "development");
  const verdict =
    place.owner === "route"
      ? {
          kind: "answer" as const,
          response: new Response("Not found", { status: 404, headers: appHeaders() }),
        }
      : await siteLock(config, request, place);
  if (verdict.kind === "answer") {
    verdict.response.headers.set(REQUEST_ID_HEADER, requestId);
    return verdict;
  }
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);
  const headers = verdict.kind === "open" ? appHeaders() : verdict.headers;
  return {
    kind: "pass",
    requestHeaders,
    responseHeaders: { ...headers, [REQUEST_ID_HEADER]: requestId },
  };
}
