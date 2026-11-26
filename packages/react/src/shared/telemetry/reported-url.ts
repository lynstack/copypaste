// The clip name is the secret: what a page's address may tell a tracker or an error report the
// host adds, which sees neither the name nor the key a URL's hash can hold.

import { CLIP_LINK_PAGE } from "@copypaste/core/paths";
import { siteRoot } from "#/shared/config";

/**
 * The path a tracker may see of the app mounted under `basePath`: its home page as it is, every
 * other page reported as the clip page's, `<basePath>/clip` (`CLIP_LINK_PAGE`).
 */
export function reportedPath(pathname: string, basePath = ""): string {
  return pathname === siteRoot(basePath) ? pathname : `${basePath}${CLIP_LINK_PAGE}`;
}

/** `url` with its clip name, query and hash gone, as a tracker may see it. */
export function reportedUrl(url: string, basePath = ""): string {
  const reported = new URL(url);
  reported.pathname = reportedPath(reported.pathname, basePath);
  reported.search = "";
  reported.hash = "";
  return reported.href;
}
