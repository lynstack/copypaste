"use client";

import { useReportedPage } from "@lynstack/copypaste/next/analytics";
import { Analytics } from "@vercel/analytics/react";
import { Suspense } from "react";
import type { VercelAnalytics } from "@/copypaste.config";

/** Where the app is mounted (`ClientConfig.basePath`), given as the layout renders outside it. */
type Mount = { basePath: string };

/** Vercel Web Analytics without clip names; only Vercel serves its script. */
export function PageAnalytics({
  settings,
  basePath,
}: Mount & { settings: VercelAnalytics | null }) {
  // In development the script loads from a CDN that the CSP doesn't allow.
  if (settings === null || process.env.NODE_ENV !== "production") return null;
  return (
    <Suspense fallback={null}>
      <TrackedAnalytics settings={settings} basePath={basePath} />
    </Suspense>
  );
}

function TrackedAnalytics({ settings, basePath }: Mount & { settings: VercelAnalytics }) {
  const { path, hideClipName } = useReportedPage(basePath);
  // The route as well as the path: unable to match params, the script reports the real path.
  return (
    <Analytics
      route={path}
      path={path}
      beforeSend={hideClipName}
      framework="next"
      // Set by Vercel at build time; they point the script at the project's own proxy path.
      basePath={settings.basePath}
      configString={settings.configString}
    />
  );
}
