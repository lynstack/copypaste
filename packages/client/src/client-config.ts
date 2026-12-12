import { DEFAULT_LOCALE, type Locale } from "@copypaste/core/locales";
import type { HostLiveSync } from "./realtime/live-sync-settings.ts";

/**
 * What the page needs from its host, which the host reads from its own settings: the path the
 * app is mounted under, the site's name, language and abuse address, and the realtime server live
 * sync goes through. Every value is public: it reaches the browser.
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
   * whose home page is at the site's root; absent, `DEFAULT_LOCALE`.
   */
  defaultLocale?: Locale;
  /** Where to report abuse or ask for a takedown, offered by every page's footer; absent, none. */
  abuseEmail?: string;
};

/** The name of a site that sets none: the app's own. */
export const DEFAULT_SITE_NAME = "CopyPaste";

/** The name `config`'s site shows: its own, else `DEFAULT_SITE_NAME`. */
export const siteNameOf = (config: ClientConfig): string => config.siteName ?? DEFAULT_SITE_NAME;

/** The language `config`'s site falls back to: its own, else `DEFAULT_LOCALE`. */
export const defaultLocaleOf = (config: ClientConfig): Locale =>
  config.defaultLocale ?? DEFAULT_LOCALE;
