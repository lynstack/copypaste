import { localeRewrites, mountRewrites } from "../routes/locale-rewrites";

export type RewrittenRequest = {
  path: string;
  query?: Record<string, string>;
  cookies?: Record<string, string>;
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
 * applies rewrites before files: each in turn on the path the ones before it produced, with
 * anchored conditions.
 */
export function serve(
  { path, query = {}, cookies = {} }: RewrittenRequest,
  headers: Headers = {},
  basePath = "",
): string {
  const values = { query, cookie: cookies, header: headers };
  const holds = (c: { type: "query" | "cookie" | "header"; key: string; value: string }) => {
    const value = values[c.type][c.key];
    return value !== undefined && new RegExp(`^${c.value}$`).test(value);
  };
  let current = path;
  for (const rule of [...mountRewrites(basePath), ...localeRewrites(basePath)]) {
    const match = sourcePattern(rule.source).exec(current);
    if (!match) continue;
    if (!(rule.has ?? []).every(holds) || (rule.missing ?? []).some(holds)) continue;
    const path = match[1];
    current = rule.destination.replace(/\/:path[*+]?/, path === undefined ? "" : `/${path}`);
  }
  return current;
}
