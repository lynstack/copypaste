import {
  APP_ROUTES,
  CLEANUP_PATH,
  API_HEALTH_PATH,
  pathBelow,
  SHARE_FOLDER,
} from "@copypaste/core/paths";

/**
 * The endpoints the app serves at the host's root whatever the base path, each matched exactly,
 * which skip the site lock: their callers (a scheduler, a health check) can't hold the unlock
 * cookie, so each checks its own secret or reveals nothing.
 */
export const UNLOCKED_ENDPOINTS: readonly string[] = [
  // The daily cleanup's scheduler; the route checks CRON_SECRET.
  CLEANUP_PATH,
  // A health check's, inside a container or a load balancer: it returns a status, nothing else.
  API_HEALTH_PATH,
];

/**
 * Whose a request's path is, for the app mounted under `basePath`:
 * - `endpoint`: one of `UNLOCKED_ENDPOINTS`;
 * - `route`: in the app's routes' folder (`APP_ROUTES`), which the rewrites send the app's paths
 *   to, asked for directly: none of its public addresses, wherever the app is mounted;
 * - `share`: in the share worker's folder (`SHARE_FOLDER`) below the base path, which a share
 *   reaches only when no share worker took it;
 * - `app`: below the base path, every other path when the app is at the root; `below` is what it
 *   names past the base path (`pathBelow`);
 * - `host`: anything else, the host's own.
 */
export type PathOwner =
  | { owner: "endpoint" }
  | { owner: "app"; below: string }
  | { owner: "share" }
  | { owner: "route" }
  | { owner: "host" };

const ROUTES_SEGMENT = APP_ROUTES.slice(1);

// The suffixes Next.js's own outputs add to a page's segment, which it serves under them.
const OUTPUT_SUFFIX = /\.(?:rsc|segments)$/;

/**
 * Whether `pathname` names the app's routes' folder, as Next.js finds a route: the whole path
 * decoded (an encoded slash splits segments too), its first segment in any case, or with the
 * suffix of one of Next.js's outputs (`.rsc`, `.segments`). A path that doesn't decode is matched
 * as it is spelled.
 */
function namesAppRoutes(pathname: string): boolean {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Matched as spelled below: no decoded form of it can be served.
  }
  const [, first = ""] = decoded.toLowerCase().split("/");
  return first.replace(OUTPUT_SUFFIX, "") === ROUTES_SEGMENT;
}

/** Whose `pathname` is (`PathOwner`). */
export function pathOwner(pathname: string, basePath: string): PathOwner {
  if (UNLOCKED_ENDPOINTS.includes(pathname)) return { owner: "endpoint" };
  if (namesAppRoutes(pathname)) return { owner: "route" };
  const below = pathBelow(pathname, basePath);
  if (below === null) return { owner: "host" };
  if (`${below}/`.startsWith(`/${SHARE_FOLDER}`)) return { owner: "share" };
  return { owner: "app", below };
}
