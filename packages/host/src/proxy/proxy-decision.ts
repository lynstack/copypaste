import { siteRoot } from "@copypaste/react/shared/config";
import { SHARE_ERROR_PARAM, SHARE_ERRORS } from "@copypaste/react/shared/share-target";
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
 * Decides every request, static files included. A request in the share worker's folder, which
 * reaches it only when no share worker took the share, it sends to the home page (303), saying
 * the share failed, before the site lock and without reading its body, which may hold what was
 * shared. A path below the base path spelled in another case it redirects (308) to the base
 * path's own. Any other of the app's it names with an ID that its log lines and its response
 * carry. A route the app's paths are rewritten to, asked for directly, gets a 404; the rest the
 * site lock (`siteLock`), then the security headers.
 */
export async function decideProxy(config: ShellConfig, request: Request): Promise<ProxyDecision> {
  const { basePath } = config.client();
  const url = new URL(request.url);
  const place = pathOwner(url.pathname, basePath);
  if (place.owner === "host") return { kind: "host" };
  if (place.owner === "share") {
    // Absolute, as a framework's proxy may take no other (Next.js's).
    const home = new URL(siteRoot(basePath), url);
    home.searchParams.set(SHARE_ERROR_PARAM, SHARE_ERRORS.failed);
    const headers = { Location: home.href, [REQUEST_ID_HEADER]: requestIdFor(request.headers) };
    return { kind: "answer", response: new Response(null, { status: 303, headers }) };
  }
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
