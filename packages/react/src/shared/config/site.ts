import { siteNameOf } from "@copypaste/client/client-config";
import { clientConfig } from "./client-config";

export {
  DEFAULT_SITE_NAME,
  defaultLocaleOf,
  LEGAL_LINK_KINDS,
  siteNameOf,
} from "@copypaste/client/client-config";

/** The name of the site the page is on (`ClientConfig.siteName`), the same in every language. */
export const siteName = (): string => siteNameOf(clientConfig());

/** A page's browser title: what it shows, then the site `name`. */
export const titleIn = (name: string, part: string) => `${part} · ${name}`;

/** A page's browser title on the site the page is on: what it shows, then the site's name. */
export const pageTitle = (part: string) => titleIn(siteName(), part);
