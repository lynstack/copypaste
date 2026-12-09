// The clip name is the secret: what a page's address may tell a tracker or an error report the
// host adds. A clip's link holds the name, and its key's secret, in the hash (`clipAddressPath`); a
// path the app has no page at holds whatever was typed there, a clip's name as well.

import { CLIP_LINK_PAGE, pathBelow } from "@copypaste/core/paths";
import { isLocale, LOCALE_PARAM } from "#/shared/i18n";

/** What a path the app has no page at is reported as, below the base path. */
const UNKNOWN_PAGE = "/not-found";

/**
 * Next.js's build output, which the host serves below the base path (its `assetPrefix`) or at
 * the root: file names the build chose, never a typed path, as a script a page loaded.
 */
const BUILD_FILES = "/_next/static/";

/** Campaign parameters (`utm_source`, …), which trackers read from the page's URL. */
const CAMPAIGN_PARAM_PREFIX = "utm_";

/** Whether a page's query parameter may reach a tracker: a known language, or a campaign's. */
const isKeptParam = (name: string, value: string) =>
  (name === LOCALE_PARAM && isLocale(value)) || name.startsWith(CAMPAIGN_PARAM_PREFIX);

/** Whether `pathname` is one of the app's pages, mounted under `basePath`: its home or `/clip`. */
function isPage(pathname: string, basePath: string): boolean {
  const below = pathBelow(pathname, basePath);
  return below === "" || below === "/" || below === CLIP_LINK_PAGE;
}

/**
 * The path a tracker may see of a page of the app mounted under `basePath`: its home and `/clip`
 * as they are, any other path as `<basePath>/not-found`.
 */
export function reportedPath(pathname: string, basePath = ""): string {
  return isPage(pathname, basePath) ? pathname : `${basePath}${UNKNOWN_PAGE}`;
}

/**
 * The page's `url` as a tracker may see it, the app being mounted under `basePath`: its path as
 * `reportedPath` reports it, no hash, and of its query only `lang` naming a language and the
 * campaign parameters (`utm_*`), none at all on a path the app has no page at.
 */
export function reportedUrl(url: string, basePath = ""): string {
  const reported = new URL(url);
  const page = isPage(reported.pathname, basePath);
  for (const [name, value] of [...reported.searchParams]) {
    if (!page || !isKeptParam(name, value)) reported.searchParams.delete(name, value);
  }
  reported.pathname = reportedPath(reported.pathname, basePath);
  reported.hash = "";
  return reported.href;
}

/**
 * A stack frame's `url` of the page's origin as an error report may hold it: a build file's path as
 * it is, without its query or hash; any other URL, the page's own, as `reportedUrl` reports it.
 */
export function reportedFrameUrl(url: string, basePath = ""): string {
  const reported = new URL(url);
  const below = pathBelow(reported.pathname, basePath);
  const isBuildFile = [reported.pathname, below].some((path) => path?.startsWith(BUILD_FILES));
  if (!isBuildFile) return reportedUrl(url, basePath);
  reported.search = "";
  reported.hash = "";
  return reported.href;
}
