import { type APP_PATHS, MANIFEST_FILE } from "@copypaste/core/paths";
import { SITE_NAME, siteRoot } from "@copypaste/react/shared/config";
import type { SiteConfig } from "../config";
import { ICON_192 } from "./icons/icon-192";
import { ICON_512 } from "./icons/icon-512";
import { ICON_MASKABLE_512 } from "./icons/icon-maskable-512";

/** Where the app serves its web app manifest, below the path it is mounted under. */
export const MANIFEST_PATH = `/${MANIFEST_FILE}` as const;

/** An icon the manifest lists, by the file name it is served at below the app's base path. */
export type AppIconName = Extract<(typeof APP_PATHS)[number], `${string}.png`>;

type AppIcon = { sizes: string; purpose?: "maskable"; base64: string };

const APP_ICONS: Record<AppIconName, AppIcon> = {
  "icon-192.png": { sizes: "192x192", base64: ICON_192 },
  "icon-512.png": { sizes: "512x512", base64: ICON_512 },
  "icon-maskable-512.png": { sizes: "512x512", purpose: "maskable", base64: ICON_MASKABLE_512 },
};

/** The manifest on `config`: the installed app opens at its home and shows its icons. */
function webAppManifest(config: SiteConfig) {
  const { basePath } = config.client();
  return {
    name: SITE_NAME,
    short_name: SITE_NAME,
    start_url: siteRoot(basePath),
    display: "browser",
    icons: Object.entries(APP_ICONS).map(([name, { sizes, purpose }]) => ({
      src: `${basePath}/${name}`,
      sizes,
      type: "image/png",
      ...(purpose ? { purpose } : {}),
    })),
  };
}

/** A file the app serves below its base path: its manifest, or one of its icons. */
export type AppFile = typeof MANIFEST_FILE | AppIconName;

/** The PNG bytes of the icon `name`. */
export const appIconBytes = (name: AppIconName) =>
  Uint8Array.from(atob(APP_ICONS[name].base64), (c) => c.charCodeAt(0));

const isIcon = (file: string): file is AppIconName => Object.hasOwn(APP_ICONS, file);

/** Every file the app serves below its base path: its manifest, then its icons. */
export const APP_FILES: readonly AppFile[] = [
  MANIFEST_FILE,
  ...Object.keys(APP_ICONS).filter(isIcon),
];

/**
 * The response for `file` on `config`; a 404 for a name that is none of the app's files. It
 * reads nothing from the request, so a framework may prerender its response for each of
 * `APP_FILES` at build.
 */
export function serveAppFile(config: SiteConfig, file: string): Response {
  if (file === MANIFEST_FILE) {
    return Response.json(webAppManifest(config), {
      headers: { "Content-Type": "application/manifest+json" },
    });
  }
  if (isIcon(file)) {
    return new Response(appIconBytes(file), { headers: { "Content-Type": "image/png" } });
  }
  return new Response(null, { status: 404 });
}
