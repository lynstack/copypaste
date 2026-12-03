"use client";

import { reportedPath, reportedUrl } from "@copypaste/host/privacy";
import { usePathname } from "next/navigation";

/** What a tracker may report of the page shown: never a clip's name or key. */
export type ReportedPage = {
  /** The page's path as `reportedPath` reports it: its route and its path alike. */
  path: string;
  /** `event` with its `url` as `reportedUrl` makes it: a tracker's last look before it sends. */
  hideClipName: <E extends { url: string }>(event: E) => E;
};

/**
 * The page shown, as a tracker the host adds may report it, the app being mounted under
 * `basePath` (`ClientConfig.basePath`). Reads Next.js's pathname, so a caller renders it inside
 * `<Suspense>`.
 */
export function useReportedPage(basePath: string): ReportedPage {
  const path = reportedPath(usePathname(), basePath);
  const hideClipName = <E extends { url: string }>(event: E): E => ({
    ...event,
    url: reportedUrl(event.url, basePath),
  });
  return { path, hideClipName };
}
