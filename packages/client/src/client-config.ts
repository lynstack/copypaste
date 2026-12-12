import type { HostLiveSync } from "./realtime/live-sync-settings.ts";

/**
 * What the page needs from its host, which the host reads from its own settings: the path the
 * app is mounted under, and the realtime server live sync goes through. Every value is public:
 * it reaches the browser.
 */
export type ClientConfig = HostLiveSync & {
  /**
   * The path the app is mounted under, its pages and its API, without a trailing slash: "" puts
   * the home page at `/` and the API at `/api`, "/paste" at `/paste` and `/paste/api`.
   */
  basePath: string;
  /** Where to report abuse or ask for a takedown, offered by every page's footer; absent, none. */
  abuseEmail?: string;
};
