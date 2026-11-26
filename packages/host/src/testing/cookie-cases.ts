/** The cookie `COOKIE_HEADER_CASES` read. */
export const COOKIE_CASES_NAME = "site_unlock";

/**
 * Cookie headers, each with the value of `COOKIE_CASES_NAME` Next.js's `request.cookies` reads in
 * it (undefined: none), which `requestCookie` must read too: the case, the header (null: none) and
 * the value.
 */
export const COOKIE_HEADER_CASES: [string, string | null, string | undefined][] = [
  ["no cookie header", null, undefined],
  ["an empty header", "", undefined],
  ["only other cookies", "lang=vi; theme=dark", undefined],
  ["a name it only begins", "site_unlock_old=1", undefined],
  ["the one cookie", "site_unlock=abc", "abc"],
  ["among others", "lang=vi; site_unlock=abc; theme=dark", "abc"],
  ["two of the name: the last", "site_unlock=first; site_unlock=last", "last"],
  ["an encoded value, decoded", "site_unlock=a%3Db", "a=b"],
  ["a value with an equals sign", "site_unlock=a=b", "a=b"],
  ["one that doesn't decode: skipped", "site_unlock=ok; site_unlock=%E0%A4%A", "ok"],
  ["a name with no value", "site_unlock", "true"],
  ["no space after the semicolon", "lang=vi;site_unlock=abc", "abc"],
];

/** The unlock cookie as the site lock sets it, which `setCookieHeader` spells as Next.js does. */
export const COOKIE_TO_SET = {
  name: COOKIE_CASES_NAME,
  value: "1798502400000.usOGug82Gy0UlqQf9RB2S5PX-vfXXzCWmOHHIMcatLw",
  path: "/paste",
  maxAge: 30 * 24 * 60 * 60,
  httpOnly: true,
  secure: true,
  sameSite: "lax",
} as const;
