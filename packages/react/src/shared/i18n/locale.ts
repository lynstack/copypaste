import { LOCALE_COOKIE, LOCALE_PARAM, pickLocale, type Locale } from "@copypaste/core/locales";

export {
  FALLBACK_LOCALE,
  homePathIn,
  isLocale,
  LOCALE_COOKIE,
  LOCALE_PARAM,
  LOCALES,
  pickLocale,
  type Locale,
  type LocaleHints,
} from "@copypaste/core/locales";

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
