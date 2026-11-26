import "server-only";
import type { SiteConfig } from "@lynstack/copypaste/host/config";
import config from "@/copypaste.config";

/**
 * The site's config as this app's settings give it: settings alone, so the pages and the version
 * load no driver's code.
 */
export const configuredSite: SiteConfig = {
  site: config.site,
  client: config.clientConfig,
};
