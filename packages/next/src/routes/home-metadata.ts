import type { SiteConfig } from "@copypaste/host/config";
import { siteRoot } from "@copypaste/react/shared/config";
import { DEFAULT_LOCALE, LOCALE_PARAM, LOCALES, type Locale } from "@copypaste/react/shared/i18n";
import type { Metadata } from "next";
import { currentLocale } from "./current-locale";

/**
 * The home page's metadata on `config`. It is the only page search engines index. They don't
 * send a language, so each language has its own URL (English at the app's root, others by
 * `?lang=`), and every copy names the others.
 */
export function createHomeMetadata(config: SiteConfig) {
  return async function generateMetadata(): Promise<Metadata> {
    const home = siteRoot(config.client().basePath);
    const homeIn = (locale: Locale) =>
      locale === DEFAULT_LOCALE ? home : `${home}?${LOCALE_PARAM}=${locale}`;
    const locale = await currentLocale();
    return {
      // The page renders its own, in the language it shows.
      title: null,
      alternates: {
        canonical: homeIn(locale),
        languages: {
          ...Object.fromEntries(LOCALES.map((l) => [l, homeIn(l)])),
          "x-default": homeIn(DEFAULT_LOCALE),
        },
      },
    };
  };
}
