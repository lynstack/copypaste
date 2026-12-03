"use client";

import { useReportedPage } from "@lynstack/copypaste/next/analytics";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { Suspense } from "react";
import type { VercelObservabilitySettings } from "@/copypaste.config";

/** Where the app is mounted (`ClientConfig.basePath`), given as the layout renders outside it. */
type Mount = { basePath: string };

/**
 * Vercel Web Analytics and Speed Insights without clip names; only Vercel serves their scripts.
 */
export function VercelObservability({
  settings,
  basePath,
}: Mount & { settings: VercelObservabilitySettings | null }) {
  // In development the scripts load from a CDN that the CSP doesn't allow.
  if (settings === null || process.env.NODE_ENV !== "production") return null;
  return (
    <Suspense fallback={null}>
      <TrackedPage settings={settings} basePath={basePath} />
    </Suspense>
  );
}

function TrackedPage({ settings, basePath }: Mount & { settings: VercelObservabilitySettings }) {
  const { path, hideClipName } = useReportedPage(basePath);
  // Set by Vercel at build time; they point each script at the project's own proxy path.
  const vercel = {
    framework: "next",
    basePath: settings.basePath,
    configString: settings.configString,
  };
  // The route as well as the path: unable to match params, a script reports the real path.
  return (
    <>
      <Analytics route={path} path={path} beforeSend={hideClipName} {...vercel} />
      <SpeedInsights route={path} beforeSend={hideClipName} {...vercel} />
    </>
  );
}
