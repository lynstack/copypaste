import { FALLBACK_LOCALE, LOCALES, type Locale } from "@copypaste/core/locales";

export { FALLBACK_LOCALE, LOCALES, type Locale };
/** The cookie that holds a language the user picked; without it the browser's languages decide. */
export const LOCALE_COOKIE = "lang";
/** The query parameter that names a page's language in its URL, for search engines. */
export const LOCALE_PARAM = "lang";

/**
 * The home page's address in `locale`, from the home page's (`siteRoot`): its own URL for each
 * language, as search engines send none, the site's `defaultLocale` at the root and the others by
 * `?lang=`.
 */
export const homePathIn = (home: string, locale: Locale, defaultLocale: Locale) =>
  locale === defaultLocale ? home : `${home}?${LOCALE_PARAM}=${locale}`;

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

/** What a request says about its language, each part absent when the request has none. */
export type LocaleHints = {
  query?: string | null;
  cookie?: string | null;
  acceptLanguage?: string | null;
};

/**
 * The language a page is served in, by the rules of `localeRewrites`: the link's `?lang=`, else
 * the one picked, else the browser's first language when the site speaks it, else the site's
 * `defaultLocale`.
 */
export function pickLocale(
  { query, cookie, acceptLanguage }: LocaleHints,
  defaultLocale: Locale,
): Locale {
  if (isLocale(query)) return query;
  if (isLocale(cookie)) return cookie;
  const first = acceptLanguage?.split(/[-;,]/)[0]?.trim().toLowerCase();
  return isLocale(first) ? first : defaultLocale;
}

/**
 * In the browser, outside any page the server served (a failed root layout): the same choice, on
 * a site whose language is `defaultLocale`.
 */
export function browserLocale(defaultLocale: Locale): Locale {
  const cookie = document.cookie
    .split(";")
    .map((pair) => pair.trim().split("="))
    .find(([name]) => name === LOCALE_COOKIE)?.[1];
  return pickLocale(
    {
      query: new URLSearchParams(window.location.search).get(LOCALE_PARAM),
      cookie,
      acceptLanguage: navigator.languages.join(","),
    },
    defaultLocale,
  );
}
