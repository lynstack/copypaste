/**
 * The value of the cookie `name` that `request` carries, decoded; undefined when it carries none.
 * Read as Next.js's `request.cookies` reads it: of two with the name, the last; one whose value
 * doesn't decode is skipped.
 */
export function requestCookie(request: Request, name: string): string | undefined {
  let found: string | undefined;
  for (const pair of (request.headers.get("cookie") ?? "").split(/; */)) {
    const splitAt = pair.indexOf("=");
    const key = splitAt === -1 ? pair : pair.slice(0, splitAt);
    if (key !== name) continue;
    try {
      found = splitAt === -1 ? "true" : decodeURIComponent(pair.slice(splitAt + 1));
    } catch {
      // Skipped, as Next.js skips it.
    }
  }
  return found;
}

/** A cookie to set (`setCookieHeader`). */
export type CookieToSet = {
  name: string;
  value: string;
  /** The path it is sent back on. */
  path: string;
  /** Seconds it lasts. */
  maxAge: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax" | "strict" | "none";
};

/**
 * The `Set-Cookie` header's value for `cookie`, spelled as Next.js's `response.cookies.set`
 * spells it, its expiry `now` (milliseconds) plus `maxAge`.
 */
export function setCookieHeader(cookie: CookieToSet, now: number): string {
  const expires = new Date(now + cookie.maxAge * 1000).toUTCString();
  const attributes = [
    `Path=${cookie.path}`,
    `Expires=${expires}`,
    `Max-Age=${cookie.maxAge}`,
    ...(cookie.secure ? ["Secure"] : []),
    ...(cookie.httpOnly ? ["HttpOnly"] : []),
    `SameSite=${cookie.sameSite}`,
  ];
  return [`${cookie.name}=${encodeURIComponent(cookie.value)}`, ...attributes].join("; ");
}
