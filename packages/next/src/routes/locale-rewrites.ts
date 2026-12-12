// No path aliases: next.config.ts loads this file, and resolves none.
import {
  API_PATHS,
  APP_PATHS,
  APP_ROUTES,
  HOST_FIRST_FILES,
  HOST_ROOT_PATHS,
  isReservedBasePath,
  NON_PAGE_PATHS,
} from "@copypaste/core/paths";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_PARAM,
  LOCALES,
  type Locale,
} from "@copypaste/react/locales";
import { APP_FILES_ROUTE } from "../app-files/app-files-route";

type Condition = { type: "query" | "cookie" | "header"; key: string; value: string };
type Rewrite = { source: string; destination: string; has?: Condition[]; missing?: Condition[] };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A file is excluded exactly; a folder, with everything under it.
const notPage = (path: string) => escapeRegExp(path) + (path.endsWith("/") ? "" : "$");
// Every page path, so no path is mistaken for a language or a file.
const PAGE_BELOW = `/:path((?!${NON_PAGE_PATHS.map(notPage).join("|")}).+)`;
const ANY = LOCALES.join("|");
// Anchored here too: Next.js anchors these patterns, but a platform reading them may not.
const exactly = (pattern: string) => `^(?:${pattern})$`;
const inQuery: Condition = { type: "query", key: LOCALE_PARAM, value: exactly(ANY) };
const inCookie: Condition = { type: "cookie", key: LOCALE_COOKIE, value: exactly(ANY) };
// Language tags are case-insensitive, and these patterns take no flags.
const caseless = (text: string) =>
  [...text].map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c)).join("");
/**
 * The browser's first language, as `pickLocale` reads it; browsers list them most preferred first.
 */
const browserPrefers = (locale: Locale): Condition => ({
  type: "header",
  key: "accept-language",
  value: exactly(`\\s*${caseless(locale)}\\s*(?:[-;,].*)?`),
});

/**
 * Serves each page from its prerendered copy in the reader's language, under the same URL, on
 * the CDN with no code run: `?lang=`, else the `lang` cookie, else the browser's first language,
 * else the site's `defaultLocale` (`ClientConfig.defaultLocale`). The pages' public paths are
 * below `basePath` (`ClientConfig.basePath`); their routes are the host's
 * `app/copypaste-app/[lang]` (`APP_ROUTES`). Rewrites before files run one after another on the
 * rewritten path, so each applies only where the ones before it don't.
 */
export function localeRewrites(basePath = "", defaultLocale: Locale = DEFAULT_LOCALE): Rewrite[] {
  // The home page has its own rule: `/:path` with an empty path would send it to `/vi/`, a route
  // the router takes for another page than `/vi`. It comes second, so its result isn't rewritten
  // again.
  const to = (locale: Locale, rule: Omit<Rewrite, "source" | "destination">): Rewrite[] => [
    { source: `${basePath}${PAGE_BELOW}`, destination: `${APP_ROUTES}/${locale}/:path`, ...rule },
    { source: basePath || "/", destination: `${APP_ROUTES}/${locale}`, ...rule },
  ];
  const others = LOCALES.filter((locale) => locale !== defaultLocale);
  return [
    ...LOCALES.flatMap((locale) => to(locale, { has: [{ ...inQuery, value: exactly(locale) }] })),
    ...LOCALES.flatMap((locale) =>
      to(locale, { has: [{ ...inCookie, value: exactly(locale) }], missing: [inQuery] }),
    ),
    ...others.flatMap((locale) =>
      to(locale, { has: [browserPrefers(locale)], missing: [inQuery, inCookie] }),
    ),
    ...to(defaultLocale, { missing: [inQuery, inCookie, ...others.map(browserPrefers)] }),
  ];
}

/** The rewrite of the app's file `path` below `basePath` to its route (`APP_FILES_ROUTE`). */
const appFileRewrite = (basePath: string) => (path: string) => ({
  source: `${basePath}/${path}`,
  destination: `${APP_FILES_ROUTE}/${path}`,
});

/**
 * What the app serves besides pages, sent to its routes in the host's `app/copypaste-app`
 * (`APP_ROUTES`): below `basePath`, its API's routes (`API_PATHS`, a folder's with one segment
 * or more) to `app/copypaste-app/api`, and each file (`APP_PATHS`: its manifest and download
 * worker; not those a host may serve its own of, `appFileFallbacks`) to
 * `app/copypaste-app/api/app-files/[file]` (`APP_FILES_ROUTE`); at the host's root whatever the
 * base path, the cleanup and the health check (`HOST_ROOT_PATHS`). The routes see the public URL,
 * so the API's handler takes the same base path. Any other path under `/api` is the host's.
 * Throws for a reserved base path (`isReservedBasePath`).
 */
export function mountRewrites(basePath = ""): Rewrite[] {
  if (isReservedBasePath(basePath)) {
    throw new Error(`The base path ${basePath} starts with a path the site's root serves`);
  }
  const api = Object.values(API_PATHS).map((route) =>
    route.endsWith("/")
      ? { source: `${basePath}${route}:path+`, destination: `${APP_ROUTES}${route}:path+` }
      : { source: `${basePath}${route}`, destination: `${APP_ROUTES}${route}` },
  );
  const atRoot = HOST_ROOT_PATHS.map((path) => ({
    source: path,
    destination: `${APP_ROUTES}${path}`,
  }));
  const files = APP_PATHS.filter(
    (path) => !path.endsWith("/") && !HOST_FIRST_FILES.includes(path),
  ).map(appFileRewrite(basePath));
  return [...api, ...atRoot, ...files];
}

/**
 * The app's files a host serves its own of when it has one (`HOST_FIRST_FILES`: `robots.txt`,
 * `sitemap.xml` and the install icons), for a host's `afterFiles`: Next.js tries them only once
 * neither the host's `public/` nor its routes (`app/robots.ts`) served the path, so a site the
 * app is embedded in keeps its own, and a site with its own mark shows it when installed.
 */
export function appFileFallbacks(basePath = ""): Rewrite[] {
  return HOST_FIRST_FILES.map(appFileRewrite(basePath));
}
