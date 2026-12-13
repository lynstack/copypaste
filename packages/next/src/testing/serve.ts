import { FALLBACK_LOCALE, type Locale } from "@copypaste/react/locales";
import { appFileFallbacks, localeRewrites, mountRewrites } from "../routes/locale-rewrites";

export type RewrittenRequest = {
  path: string;
  query?: Record<string, string>;
  cookies?: Record<string, string>;
  /** The host's own files and routes, e.g. its `public/robots.txt`; none by default. */
  hostServes?: readonly string[];
};
type Headers = Record<string, string>;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A rewrite's source as a regular expression capturing its `/:path`, as Next.js matches it: in any
 * case (`caseSensitiveRoutes` off), and with `*`, zero segments too, the slash before them gone.
 */
function sourcePattern(source: string): RegExp {
  const [before = "", after] = source.split(/\/:path(?=[(*+])/);
  if (after === undefined) return new RegExp(`^${escapeRegExp(source)}$`, "i");
  const repeat: Partial<Record<string, string>> = { "*": "(?:/(.*))?", "+": "/(.+)" };
  const capture = repeat[after.charAt(0)] ?? `/(${after.slice(1, -1)})`;
  return new RegExp(`^${escapeRegExp(before)}${capture}$`, "i");
}

/**
 * Where the rewrites of the app mounted under `basePath` send a request, applied as Next.js
 * applies them: those before files each in turn on the path the ones before it produced, with
 * anchored conditions; then, unless the host serves the path itself (`hostServes`), those after
 * files (`appFileFallbacks`). On a site whose language is `defaultLocale`.
 */
export function serve(
  { path, query = {}, cookies = {}, hostServes = [] }: RewrittenRequest,
  headers: Headers = {},
  basePath = "",
  defaultLocale: Locale = FALLBACK_LOCALE,
): string {
  const values = { query, cookie: cookies, header: headers };
  const holds = (c: { type: "query" | "cookie" | "header"; key: string; value: string }) => {
    const value = values[c.type][c.key];
    return value !== undefined && new RegExp(`^${c.value}$`).test(value);
  };
  let current = path;
  const apply = (rules: ReturnType<typeof mountRewrites>) => {
    for (const rule of rules) {
      const match = sourcePattern(rule.source).exec(current);
      if (!match) continue;
      if (!(rule.has ?? []).every(holds) || (rule.missing ?? []).some(holds)) continue;
      const path = match[1];
      current = rule.destination.replace(/\/:path[*+]?/, path === undefined ? "" : `/${path}`);
    }
  };
  apply([...mountRewrites(basePath), ...localeRewrites(basePath, defaultLocale)]);
  if (!hostServes.includes(current)) apply(appFileFallbacks(basePath));
  return current;
}
