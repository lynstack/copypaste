import { MANIFEST_PATH } from "@copypaste/host/app-files";

/**
 * The manifest of the app mounted under `basePath`. Browsers fetch a manifest without cookies
 * unless asked, so behind `SITE_PASSWORD` it would get the lock page; Next.js's
 * `metadata.manifest` asks only on Vercel previews.
 */
export function ManifestLink({ basePath }: { basePath: string }) {
  return <link rel="manifest" href={`${basePath}${MANIFEST_PATH}`} crossOrigin="use-credentials" />;
}
