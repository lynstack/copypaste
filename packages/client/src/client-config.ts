import { FALLBACK_LOCALE, type Locale } from "@copypaste/core/locales";
import type { HostLiveSync } from "./realtime/live-sync-settings.ts";

/**
 * What the page needs from its host, which the host reads from its own settings: the path the
 * app is mounted under, the site's name, language, abuse address and pages on its terms, and the
 * realtime server live sync goes through. Every value is public: it reaches the browser.
 */
export type ClientConfig = HostLiveSync & {
  /**
   * The path the app is mounted under, its pages and its API, without a trailing slash: "" puts
   * the home page at `/` and the API at `/api`, "/paste" at `/paste` and `/paste/api`.
   */
  basePath: string;
  /** The site's name, the same in every language; absent, `DEFAULT_SITE_NAME`. */
  siteName?: string;
  /**
   * The language a reader gets who names none and whose browser's the site doesn't speak, and
   * whose home page is at the site's root; absent, `FALLBACK_LOCALE`.
   */
  defaultLocale?: Locale;
  /** Where to report abuse or ask for a takedown, offered by every page's footer; absent, none. */
  abuseEmail?: string;
  /** The site's own pages each page's footer links to, by kind; one absent is not linked. */
  legalLinks?: LegalLinks;
};

/** The kinds of page on a site's terms a footer links to, in the order it shows them. */
export const LEGAL_LINK_KINDS = ["privacy", "terms"] as const;
export type LegalLinkKind = (typeof LEGAL_LINK_KINDS)[number];

/** The address of each page on a site's terms it has: `https://…`, or a path on the site. */
export type LegalLinks = Partial<Record<LegalLinkKind, string>>;

/** The name of a site that sets none: the app's own. */
export const DEFAULT_SITE_NAME = "CopyPaste";

/** The name `config`'s site shows: its own, else `DEFAULT_SITE_NAME`. */
export const siteNameOf = (config: ClientConfig): string => config.siteName ?? DEFAULT_SITE_NAME;

/** The language `config`'s site falls back to: its own, else `FALLBACK_LOCALE`. */
export const defaultLocaleOf = (config: ClientConfig): Locale =>
  config.defaultLocale ?? FALLBACK_LOCALE;
