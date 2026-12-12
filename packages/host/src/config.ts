import type { ClientConfig } from "@copypaste/client/client-config";
import type { ServerDeps } from "@copypaste/server/api";
import type { BrandTokens } from "@copypaste/ui/brand";
import type { LogInputs } from "./log";

/** How the app writes a line: a logger made on `LOG_EVENTS`, the API's events among them. */
type CopypasteLog = <E extends keyof LogInputs & string>(event: E, input: LogInputs[E]) => void;

// What the app runs on, given by its host from its own settings: each value read when a request
// first needs it, so what a request never reaches may be unset. In three parts, so each part of
// the app loads only the code of what it reads: the pages none of a driver's, the proxy none of
// the database's.

/** The site's settings, and what the pages need from the host: what the pages and version read. */
export type SiteConfig = {
  site: {
    /** The public address pages name themselves by in their metadata. */
    url: () => URL;
    /** The deployment this build is, which open pages compare to notice a new one; null: none. */
    deploymentId: () => string | null;
    /** Each theme's brand color, with the text on it, in place of the primary; absent, none. */
    brand?: () => BrandTokens;
  };
  /** What the pages need from the host (`ClientConfig`), and what the CSP allows them to reach. */
  client: () => ClientConfig;
};

/** The site's, its log, where its files' links point and its password: what the proxy reads. */
export type ShellConfig = SiteConfig & {
  /** With one, every visitor sees only a password page until they give it. */
  password: () => string | null;
  log: CopypasteLog;
  /**
   * The origins pages upload files to and download them from, which the CSP allows; none on a
   * host that runs without a file store. Throws when the store's settings are missing or wrong.
   */
  fileOrigins: () => string[];
};

/**
 * Everything the app runs on: the shell's, and the API's database, file store, live sync, cron
 * secret and limits.
 */
export type AppConfig = ShellConfig & {
  api: Pick<
    ServerDeps,
    | "db"
    | "storage"
    | "liveSync"
    | "cronSecret"
    | "siteLimits"
    | "databaseSizeLimitBytes"
    | "fileStorageLimitBytes"
    | "addressBudgets"
  >;
};
