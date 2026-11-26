import {
  API_HEALTH_PATH,
  API_PATHS,
  CLEANUP_PATH,
  CLIP_SUBROUTES,
  clipFileRoute,
  HOST_ROOT_PATHS,
} from "@copypaste/core/paths";

/** The HTTP methods the API answers. */
type ApiMethod = "GET" | "PUT" | "POST" | "DELETE";

// A clip's own route; the request names the clip in a header (`parseSlug`), never in the path.
const CLIP = API_PATHS.clip;

/**
 * Every route the API's handler answers, by its path under the base path (a `[param]` segment
 * matching any one segment) or, in `AT_HOST_ROOT`, at the host's root, and the route each method
 * runs, by its name in `createApiRoutes`.
 */
export const ROUTE_TABLE = {
  [CLIP]: { GET: "getClip", PUT: "saveClip", DELETE: "removeClip" },
  [`${CLIP}${CLIP_SUBROUTES.extend}` as const]: { POST: "changeClipExpiry" },
  [`${CLIP}${CLIP_SUBROUTES.files}` as const]: { POST: "startFileUpload" },
  [`${CLIP}${clipFileRoute("[fileId]")}` as const]: {
    GET: "getFileUrl",
    POST: "confirmFileUpload",
    DELETE: "removeFile",
  },
  [`${CLIP}${CLIP_SUBROUTES.reveal}` as const]: { POST: "revealClip" },
  [`${CLIP}${CLIP_SUBROUTES.realtime}` as const]: { POST: "grantRealtimeAccess" },
  [API_PATHS.settings]: { GET: "getSiteSettings" },
  [CLEANUP_PATH]: { GET: "runCleanup" },
  [API_HEALTH_PATH]: { GET: "checkHealth" },
} as const satisfies Record<string, Partial<Record<ApiMethod, string>>>;

export type ApiRouteTemplate = keyof typeof ROUTE_TABLE;

/** The routes answered at the host's root whatever the base path: no link names them. */
export const AT_HOST_ROOT: ReadonlySet<ApiRouteTemplate> = new Set(HOST_ROOT_PATHS);

const isParam = (segment: string) => segment.startsWith("[") && segment.endsWith("]");

/**
 * The params `route` takes from `pathname`, by name; null when the path isn't the route's. An
 * empty segment, or one that isn't valid percent-encoding, matches no param.
 */
export function matchRoute(route: string, pathname: string): Record<string, string> | null {
  const parts = route.split("/");
  const segments = pathname.split("/");
  if (parts.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of parts.entries()) {
    const segment = segments[i] ?? "";
    if (!isParam(part)) {
      if (part !== segment) return null;
      continue;
    }
    if (segment === "") return null;
    try {
      params[part.slice(1, -1)] = decodeURIComponent(segment);
    } catch {
      return null;
    }
  }
  return params;
}
