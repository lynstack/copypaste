import type { SiteConfig } from "@copypaste/host/config";
import { defaultLocaleOf, siteNameOf, siteRoot } from "@copypaste/react/shared/config";
import { homePathIn, LOCALES, MESSAGES, type Locale } from "@copypaste/react/shared/i18n";
import type { Metadata } from "next";
import { currentLocale } from "./current-locale";

/** Each language as Open Graph names it, by its region. */
const OPEN_GRAPH_LOCALE: Record<Locale, string> = { en: "en_US", vi: "vi_VN" };

/**
 * The home page's metadata on `config`. It is the only page search engines index. They don't
 * send a language, so each language has its own URL (`homePathIn`), and every copy names the
 * others. A link to it shared in a chat previews with its title and description (Open Graph and
 * Twitter's card), prerendered, so they name no files, which only some sites take.
 */
export function createHomeMetadata(config: SiteConfig) {
  return async function generateMetadata(): Promise<Metadata> {
    const client = config.client();
    const home = siteRoot(client.basePath);
    const name = siteNameOf(client);
    const defaultLocale = defaultLocaleOf(client);
    const homeIn = (locale: Locale) => homePathIn(home, locale, defaultLocale);
    const locale = await currentLocale();
    const { site } = MESSAGES[locale];
    const title = site.title(name, false);
    return {
      // The page renders its own, in the language it shows.
      title: null,
      alternates: {
        canonical: homeIn(locale),
        languages: {
          ...Object.fromEntries(LOCALES.map((l) => [l, homeIn(l)])),
          "x-default": homeIn(defaultLocale),
        },
      },
      openGraph: {
        type: "website",
        siteName: name,
        title,
        description: site.description,
        url: homeIn(locale),
        locale: OPEN_GRAPH_LOCALE[locale],
        alternateLocale: LOCALES.filter((l) => l !== locale).map((l) => OPEN_GRAPH_LOCALE[l]),
      },
      twitter: { card: "summary", title, description: site.description },
    };
  };
}
