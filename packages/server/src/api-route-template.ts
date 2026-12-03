import {
  API_HEALTH_PATH,
  API_PATHS,
  CLEANUP_PATH,
  CLIP_SUBROUTES,
  clipFileRoute,
  clipLinkRoute,
  byLinkFileRoute,
  HOST_ROOT_PATHS,
} from "@copypaste/core/paths";

/** The HTTP methods the API serves. */
type ApiMethod = "GET" | "PUT" | "POST" | "DELETE";

// A clip's own route; the request names the clip in a header (`parseSlug`), never in the path.
const CLIP = API_PATHS.clip;

/**
 * Every route the API's handler serves, by its path under the base path (a `[param]` segment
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
  [`${CLIP}${CLIP_SUBROUTES.keySlots}` as const]: { POST: "addKeySlot" },
  [`${CLIP}${CLIP_SUBROUTES.rekey}` as const]: { POST: "rekeyClip" },
  [`${CLIP}${CLIP_SUBROUTES.links}` as const]: { GET: "listClipLinks", POST: "addClipLink" },
  [`${CLIP}${clipLinkRoute("[linkId]")}` as const]: { DELETE: "removeClipLink" },
  [`${CLIP}${CLIP_SUBROUTES.byLink}` as const]: { GET: "getClipByLink" },
  [`${CLIP}${CLIP_SUBROUTES.byLinkRealtime}` as const]: { POST: "grantRealtimeByLink" },
  [`${CLIP}${byLinkFileRoute("[fileId]")}` as const]: { GET: "getFileUrlByLink" },
  [`${CLIP}${CLIP_SUBROUTES.byLinkInbox}` as const]: { GET: "getInboxByLink" },
  [`${CLIP}${CLIP_SUBROUTES.byLinkEntries}` as const]: { POST: "sendEntryByLink" },
  [`${CLIP}${CLIP_SUBROUTES.entries}` as const]: {
    GET: "listClipEntries",
    DELETE: "dropClipEntries",
  },
  [API_PATHS.settings]: { GET: "getSiteSettings" },
  [CLEANUP_PATH]: { GET: "runCleanup" },
  [API_HEALTH_PATH]: { GET: "checkHealth" },
} as const satisfies Record<string, Partial<Record<ApiMethod, string>>>;

export type ApiRouteTemplate = keyof typeof ROUTE_TABLE;

/** The routes served at the host's root whatever the base path: no link names them. */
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
