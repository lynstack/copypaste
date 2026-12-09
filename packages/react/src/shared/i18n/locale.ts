import { DEFAULT_LOCALE, LOCALES, type Locale } from "@copypaste/core/locales";

export { DEFAULT_LOCALE, LOCALES, type Locale };
/** The cookie that holds a language the user picked; without it the browser's languages decide. */
export const LOCALE_COOKIE = "lang";
/** The query parameter that names a page's language in its URL, for search engines. */
export const LOCALE_PARAM = "lang";

/**
 * The home page's address in `locale`, from the home page's (`siteRoot`): its own URL for each
 * language, as search engines send none, English at the root and the others by `?lang=`.
 */
export const homePathIn = (home: string, locale: Locale) =>
  locale === DEFAULT_LOCALE ? home : `${home}?${LOCALE_PARAM}=${locale}`;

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
 * the one picked, else the browser's first language when the site speaks it, else English.
 */
export function pickLocale({ query, cookie, acceptLanguage }: LocaleHints): Locale {
  if (isLocale(query)) return query;
  if (isLocale(cookie)) return cookie;
  const first = acceptLanguage?.split(/[-;,]/)[0]?.trim().toLowerCase();
  return isLocale(first) ? first : DEFAULT_LOCALE;
}

/** In the browser, outside any page the server served (a failed root layout): the same choice. */
export function browserLocale(): Locale {
  const cookie = document.cookie
    .split(";")
    .map((pair) => pair.trim().split("="))
    .find(([name]) => name === LOCALE_COOKIE)?.[1];
  return pickLocale({
    query: new URLSearchParams(window.location.search).get(LOCALE_PARAM),
    cookie,
    acceptLanguage: navigator.languages.join(","),
  });
}
