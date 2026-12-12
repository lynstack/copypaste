import {
  API_FOLDER,
  type APP_PATHS,
  DOWNLOAD_WORKER_FILE,
  MANIFEST_FILE,
  ROBOTS_FILE,
  SHARE_FOLDER,
  SHARE_WORKER_FILE,
  SITEMAP_FILE,
} from "@copypaste/core/paths";
import { defaultLocaleOf, siteNameOf, siteRoot } from "@copypaste/react/shared/config";
import { DOWNLOAD_WORKER_SOURCE } from "@copypaste/react/shared/download";
import { homePathIn, LOCALES } from "@copypaste/react/shared/i18n";
import { SHARE_FIELDS, shareWorkerSource } from "@copypaste/react/shared/share-target";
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

/**
 * The manifest on `config`: the installed app opens at its home in a window of its own, shows its
 * icons, and takes what other apps share (`SHARE_FOLDER`, where the share worker keeps it). Its
 * scope and id are left to the browser, from `start_url`: setting either would change the
 * identity of an app already installed.
 */
function webAppManifest(config: SiteConfig) {
  const client = config.client();
  const { basePath } = client;
  const name = siteNameOf(client);
  return {
    name,
    short_name: name,
    start_url: siteRoot(basePath),
    display: "standalone",
    share_target: {
      action: `${basePath}/${SHARE_FOLDER}`,
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: SHARE_FIELDS.title,
        text: SHARE_FIELDS.text,
        url: SHARE_FIELDS.url,
        files: [{ name: SHARE_FIELDS.files, accept: ["*/*"] }],
      },
    },
    icons: Object.entries(APP_ICONS).map(([name, { sizes, purpose }]) => ({
      src: `${basePath}/${name}`,
      sizes,
      type: "image/png",
      ...(purpose ? { purpose } : {}),
    })),
  };
}

/** The address of `path` on the site `config` names itself by. */
const absolute = (config: SiteConfig, path: string) => new URL(path, config.site.url()).href;

/**
 * What crawlers may read: everything but the API. The clip page names no clip, and its metadata
 * keeps it out of the index. Where the app is mounted under a base path, the site's root serves
 * its own, which may name this one's sitemap.
 */
function robotsText(config: SiteConfig) {
  const { basePath } = config.client();
  return [
    "User-agent: *",
    `Disallow: ${basePath}/${API_FOLDER}`,
    `Sitemap: ${absolute(config, `${basePath}/${SITEMAP_FILE}`)}`,
    "",
  ].join("\n");
}

/** XML's own escapes, for an address in the sitemap. */
const xmlEscaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/**
 * The pages search engines index: the home page, once for each language (`homePathIn`), each
 * naming the others, as its metadata does.
 */
function sitemapXml(config: SiteConfig) {
  const client = config.client();
  const home = siteRoot(client.basePath);
  const defaultLocale = defaultLocaleOf(client);
  const at = (locale: (typeof LOCALES)[number]) =>
    xmlEscaped(absolute(config, homePathIn(home, locale, defaultLocale)));
  const alternates = [
    ...LOCALES.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${at(l)}"/>`),
    `<xhtml:link rel="alternate" hreflang="x-default" href="${at(defaultLocale)}"/>`,
  ].join("");
  const urls = LOCALES.map((locale) => `<url><loc>${at(locale)}</loc>${alternates}</url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

/**
 * A file the app serves below its base path: its manifest, robots, sitemap, download worker,
 * share worker, or an icon.
 */
export type AppFile =
  | typeof MANIFEST_FILE
  | typeof ROBOTS_FILE
  | typeof SITEMAP_FILE
  | typeof DOWNLOAD_WORKER_FILE
  | typeof SHARE_WORKER_FILE
  | AppIconName;

/** The PNG bytes of the icon `name`. */
export const appIconBytes = (name: AppIconName) =>
  Uint8Array.from(atob(APP_ICONS[name].base64), (c) => c.charCodeAt(0));

const isIcon = (file: string): file is AppIconName => Object.hasOwn(APP_ICONS, file);

/**
 * Every file the app serves below its base path: its manifest, robots, sitemap, download and
 * share workers, then its icons.
 */
export const APP_FILES: readonly AppFile[] = [
  MANIFEST_FILE,
  ROBOTS_FILE,
  SITEMAP_FILE,
  DOWNLOAD_WORKER_FILE,
  SHARE_WORKER_FILE,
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
  if (file === ROBOTS_FILE) {
    return new Response(robotsText(config), { headers: { "Content-Type": "text/plain" } });
  }
  if (file === SITEMAP_FILE) {
    return new Response(sitemapXml(config), { headers: { "Content-Type": "application/xml" } });
  }
  if (file === DOWNLOAD_WORKER_FILE) {
    return new Response(DOWNLOAD_WORKER_SOURCE, { headers: { "Content-Type": "text/javascript" } });
  }
  if (file === SHARE_WORKER_FILE) {
    const source = shareWorkerSource(siteRoot(config.client().basePath));
    return new Response(source, { headers: { "Content-Type": "text/javascript" } });
  }
  if (isIcon(file)) {
    return new Response(appIconBytes(file), { headers: { "Content-Type": "image/png" } });
  }
  return new Response(null, { status: 404 });
}
