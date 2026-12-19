// The folder of the host's `app/` holding every route of the app, which no URL names.
const ROUTES_FOLDER = "copypaste-app";

/**
 * Where the app's routes are in the host's `app/`: one folder of their own, so a host's own
 * dynamic segments (`app/[slug]`, `app/api/[...x]`) sit beside them. Rewrites send the app's
 * public paths there (`localeRewrites`, `mountRewrites` in `@copypaste/next`), and the proxy
 * responds with a 404 to a request that names it.
 */
export const APP_ROUTES = `/${ROUTES_FOLDER}` as const;

/** The folder of the app's API below its base path, whose routes are `API_PATHS`. */
export const API_FOLDER = "api/";

/** The app's web app manifest, a file below its base path. */
export const MANIFEST_FILE = "manifest.webmanifest";

/** What crawlers may read, a file below the base path: at the site's root only without one. */
export const ROBOTS_FILE = "robots.txt";

/** The pages search engines index (the home page in each language), a file below the base path. */
export const SITEMAP_FILE = "sitemap.xml";

/**
 * The service worker that hands the browser a file as the page streams it (`@copypaste/react`'s
 * `shared/download`), a file below the base path.
 */
export const DOWNLOAD_WORKER_FILE = "download-worker.js";

/**
 * The folder below the base path the download worker alone responds in, its scope: an address in
 * it names one download a page offered the worker. No host serves it, so it is none of
 * `APP_PATHS`; a request the worker lets through finds no page.
 */
export const DOWNLOADS_FOLDER = "clip-downloads/";

/**
 * The service worker that keeps what another app shares with the installed app
 * (`@copypaste/react`'s `shared/share-target`), a file below the base path.
 */
export const SHARE_WORKER_FILE = "share-worker.js";

/**
 * The folder below the base path the share worker alone responds in, its scope: the manifest's
 * share target posts there. No host serves it, so it is none of `APP_PATHS`; a request the worker
 * doesn't take, the proxy sends to the home page.
 */
export const SHARE_FOLDER = "clip-share/";

/** The icons the app's manifest lists, files below the base path: an installed app shows them. */
export const APP_ICON_FILES = ["icon-192.png", "icon-512.png", "icon-maskable-512.png"] as const;

/**
 * The app's files a host serves its own of when it has one: the robots and sitemap of a site the
 * app is embedded in, and the icons of a site with its own mark. The app's are rewritten to only
 * after the host's files and routes (`appFileFallbacks` in `@copypaste/next`).
 */
export const HOST_FIRST_FILES: readonly string[] = [ROBOTS_FILE, SITEMAP_FILE, ...APP_ICON_FILES];

/**
 * What the app serves below the path it is mounted under (its base path) that isn't a page: a
 * folder (`API_FOLDER`) or a file. Rewrites send each file, and each of the API's routes, to the
 * host's route for it (`mountRewrites` in `@copypaste/next`).
 */
export const APP_PATHS = [
  API_FOLDER,
  MANIFEST_FILE,
  ROBOTS_FILE,
  SITEMAP_FILE,
  DOWNLOAD_WORKER_FILE,
  SHARE_WORKER_FILE,
  ...APP_ICON_FILES,
] as const;

/**
 * What the root serves that isn't a page: the app's own (`APP_PATHS`), and Next.js's and the
 * host's files, never rewritten to a language. A new route or file at the root of `app/` or
 * `public/` goes here (a test checks it).
 */
export const NON_PAGE_PATHS = [
  ...APP_PATHS,
  `${ROUTES_FOLDER}/`,
  "_next/",
  "_vercel/",
  "favicon.ico",
  "icon.svg",
  "apple-icon.png",
] as const;

/**
 * The routes of the app's API below the base path (in `APP_PATHS`' "api/"), each a path or, ending
 * in "/", a folder: what the rewrites send to the host's routes for them, and nothing else there.
 */
export const API_PATHS = {
  clip: "/api/clip",
  clipSubroutes: "/api/clip/",
  liveSync: "/api/live-sync",
  settings: "/api/settings",
  version: "/api/version",
} as const;

/**
 * The API's routes about one clip, each after the clip's own (`API_PATHS.clip`): the server's
 * route table and the browser's calls both build their paths from them. No path names the clip,
 * which a request names in a header (`CLIP_NAME_HEADER`), out of every access log's reach.
 */
export const CLIP_SUBROUTES = {
  extend: "/extend",
  files: "/files",
  reveal: "/reveal",
  realtime: "/realtime",
  keySlots: "/key-slots",
  rekey: "/key",
  links: "/links",
  /** A clip as a read-only or write-only link's holder reaches it, by the link alone. */
  byLink: "/by-link",
  byLinkRealtime: "/by-link/realtime",
  /** What a write-only link's holder is told of the clip, and where it sends its entries. */
  byLinkInbox: "/by-link/inbox",
  byLinkEntries: "/by-link/entries",
  /** The entries a clip holds unmerged, to a device holding its name. */
  entries: "/entries",
} as const;

/** The route of the clip's file `fileId`, after the clip's own, as `CLIP_SUBROUTES` are. */
export const clipFileRoute = <I extends string>(fileId: I) =>
  `${CLIP_SUBROUTES.files}/${fileId}` as const;

/** The route of a clip's file `fileId` by a link, after the clip's own, as `CLIP_SUBROUTES` are. */
export const byLinkFileRoute = <I extends string>(fileId: I) =>
  `${CLIP_SUBROUTES.byLink}/files/${fileId}` as const;

/** The route of the clip's link `linkId`, after the clip's own, as `CLIP_SUBROUTES` are. */
export const clipLinkRoute = <I extends string>(linkId: I) =>
  `${CLIP_SUBROUTES.links}/${linkId}` as const;

/**
 * Where a client that can't hold the unlock cookie (the CLI) trades the site password for a pass,
 * below the base path. The proxy handles it, on a locked site and an open one: no route is there.
 */
export const SITE_UNLOCK_PATH = "/api/site-unlock";

/**
 * The daily cleanup, which the host's scheduler calls at the host's root whatever the base path:
 * no link names it, and a scheduler's address (`vercel.json`) can't follow a setting.
 */
export const CLEANUP_PATH = "/api/cron/cleanup";

/**
 * Whether the server reaches its database and file store, which a host's or a container's health
 * check calls at the host's root whatever the base path, with no password: it responds with a
 * status only.
 */
export const API_HEALTH_PATH = "/api/health";

/** The API's routes at the host's root whatever the base path: a scheduler's, a health check's. */
export const HOST_ROOT_PATHS = [CLEANUP_PATH, API_HEALTH_PATH] as const;

/**
 * What `pathname` names past `basePath`: "" for the base path itself, else from its "/"; null
 * when it isn't below it. The base path is compared ignoring case, as Next.js matches rewrites.
 */
export function pathBelow(pathname: string, basePath: string): string | null {
  const prefix = pathname.slice(0, basePath.length);
  if (prefix.toLowerCase() !== basePath.toLowerCase()) return null;
  const rest = pathname.slice(basePath.length);
  return rest === "" || rest.startsWith("/") ? rest : null;
}

/** What the root serves besides pages (`NON_PAGE_PATHS`), each a first segment. */
const RESERVED_SEGMENTS: readonly string[] = NON_PAGE_PATHS.map((path) => path.replace(/\/$/, ""));

/**
 * The page that shows the clip named in its link's fragment (`clipAddressPath` in
 * `@copypaste/core/clip-link`), below the base path: no request for it names the clip.
 */
export const CLIP_LINK_PAGE = "/clip";

/**
 * Whether `basePath` starts with a segment the root serves (`NON_PAGE_PATHS`), in any case:
 * mounted there, the app would hide it, or be taken for it.
 */
export function isReservedBasePath(basePath: string): boolean {
  const [, first = ""] = basePath.toLowerCase().split("/");
  return RESERVED_SEGMENTS.includes(first);
}

/**
 * The app's home page under `basePath`, which every path of the app is below: the path its
 * cookies are scoped to, so a host's own pages don't receive them.
 */
export const siteRoot = (basePath: string) => basePath || "/";
