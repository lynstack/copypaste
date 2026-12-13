import {
  type ClientConfig,
  LEGAL_LINK_KINDS,
  type LegalLinkKind,
  type LegalLinks,
} from "@copypaste/client/client-config";
import { type AddressBudgets, type SiteLimits, withoutFiles } from "@copypaste/core/limits";
import { FALLBACK_LOCALE, LOCALES, type Locale } from "@copypaste/core/locales";
import { isReservedBasePath } from "@copypaste/core/paths";
import type { LogSettings } from "@copypaste/logger/settings";
import { CronSecret, StunUrls } from "@copypaste/protocol/settings";
import type { BrandTokens } from "@copypaste/ui/brand";
import * as v from "valibot";
import { atBuild, type BuildDefines, writtenAtBuild } from "./at-build.ts";
import { readBrand, type BrandSources } from "./brand-settings.ts";
import {
  DB_DRIVER_KEY,
  type DbSettings,
  type DbSources,
  readDb,
  readPostgresUrl,
} from "./db-settings.ts";
import {
  readAddressBudgets,
  readDatabaseSizeLimit,
  readFileStorageLimit,
  readSiteLimits,
  type LimitSources,
} from "./limit-settings.ts";
import {
  liveSyncSettings,
  REALTIME_DRIVER_KEY,
  type LiveSyncConfig,
  type LiveSyncSources,
} from "./live-sync-settings.ts";
import { logDefaults, type LogSources, readLog } from "./log-settings.ts";
import { oneOf, optional, readSettings, required, settingName, TEXT } from "./read-settings.ts";
import { UNSET, type Source } from "./source.ts";
import {
  hasFileStore,
  readFileOrigins,
  readStorage,
  STORAGE_DRIVER_KEY,
  type StorageSettings,
  type StorageSources,
} from "./storage-settings.ts";
import { readSupabase, type SupabaseSources } from "./supabase-settings.ts";
import { readTracing, type TracingSettings, type TracingSources } from "./tracing-settings.ts";

/** The log's settings when it has none, or a malformed one. */
export const DEFAULT_LOG_SETTINGS: LogSettings = logDefaults("copypaste");

/** The path the app is mounted under: "/paste", "/tools/paste"; never one the root serves. */
const BasePath = v.pipe(
  v.string(),
  v.regex(/^(\/[A-Za-z0-9._~-]+)+$/, "must be a path such as /paste: a slash first, none last"),
  v.check(
    (path) => !isReservedBasePath(path),
    "can't start with a path the site's root serves (/api, /copypaste-app, /_next, …)",
  ),
);

/** A site's name, shown in its header, its titles and its link previews. */
const SiteName = v.pipe(
  v.string(),
  v.maxLength(40, "must be at most 40 characters"),
  v.regex(/^[^\p{Cc}]*$/u, "must hold no control characters, such as a line break"),
);

/**
 * A page on a site's terms: an `https://` address, or a path on the site, never another scheme,
 * which a link could run.
 */
const LegalUrl = v.pipe(
  v.string(),
  v.check(
    (value) =>
      /^\/(?![/\\])\S*$/.test(value) || (URL.canParse(value) && /^https:\/\/\S+$/.test(value)),
    "must be an https:// address, or a path on this site such as /privacy",
  ),
);

const Email = v.pipe(v.string(), v.email("must be an email address such as abuse@example.com"));

const SiteUrl = v.pipe(
  v.string(),
  v.url("must be a URL, e.g. https://example.com"),
  v.transform((value) => new URL(value)),
);

/**
 * Where each setting of the app comes from (`env("NAME")`, `fixed(…)`, `firstSet(…)`). A driver's
 * own settings may be left out when another driver is used; asked for, they fail, saying so.
 */
export type CopypasteSources = {
  /** Read at build. The path the app is mounted under; unset, the root. */
  basePath: Source;
  site: {
    /** Read at build. The site's name, the same in every language; unset, `DEFAULT_SITE_NAME`. */
    name?: Source;
    /** Read at build. The language of a reader who names none (`LOCALES`); unset, English. */
    language?: Source;
    /** Read at build. Each theme's brand color, in place of the primary color; unset, the app's. */
    brand?: BrandSources;
    /** Read at build. The site's pages on its terms, by kind; one unset is not linked. */
    legal?: Partial<Record<LegalLinkKind, Source>>;
    /** Read at build. The address pages name themselves by in their metadata. */
    url: Source;
    /** Read at build. The deployment this build is; unset, none. */
    deploymentId: Source;
    /** Read at build. Where to report abuse or ask for a takedown, on every page; unset, none. */
    abuseEmail?: Source;
  };
  /** A password every visitor gives before the site shows anything; unset, the site is open. */
  password: Source;
  /**
   * The Bearer token the cleanup's scheduler sends, at least 32 characters; unset, every call is
   * refused.
   */
  cronSecret: Source;
  log: LogSources;
  /** Where the server's spans are sent and which are kept; unset, the server makes none. */
  tracing?: TracingSources;
  /** What clips may hold and how long they last; each unset takes its default. */
  limits: LimitSources;
  supabase?: SupabaseSources;
  db: DbSources;
  storage: StorageSources;
  liveSync: LiveSyncSources;
};

/**
 * The app's config, as `defineCopypasteConfig` makes it from a host's config file: each setting
 * read when asked (never when made), checked by its rule; throws when not.
 */
export type CopypasteConfig = {
  basePath: () => string;
  /**
   * The site's language: a reader who names none and whose browser's the site doesn't speak
   * gets it, and its home page is at the root. `FALLBACK_LOCALE` unless the site sets one.
   */
  defaultLocale: () => Locale;
  site: {
    url: () => URL;
    deploymentId: () => string | null;
    /** Each theme's brand color, with the text on it; a theme the site doesn't brand left out. */
    brand: () => BrandTokens;
  };
  /** What the pages are given, as set, each unset left out: they check each where they use it. */
  clientConfig: () => ClientConfig;
  password: () => string | null;
  cronSecret: () => string | null;
  log: () => LogSettings;
  /** How the server's traces are kept; null when it makes none (`readTracing`). */
  tracing: () => TracingSettings | null;
  /**
   * The limits the server holds clips to and tells its clients: the operator's, with no files
   * (`NO_FILES`) on a host that runs without a file store.
   */
  siteLimits: () => SiteLimits;
  /**
   * The database's size limit, in bytes: the daily cleanup warns near it, and no clip is made
   * once the database holds most of it. Null: no limit.
   */
  databaseSizeLimitBytes: () => number | null;
  /**
   * What the site's files may hold together, in bytes: past it, uploads are refused. Null: no
   * limit.
   */
  fileStorageLimitBytes: () => number | null;
  /**
   * What each client address may store and be sent in a day; null when the host sets no amount.
   * Throws a `LoggableError` for an amount set without the header to read the address from.
   */
  addressBudgets: () => AddressBudgets | null;
  db: () => DbSettings;
  /** The plain Postgres's URL, whichever driver the app runs on: what its migrations go to. */
  postgresUrl: () => string;
  /** The file store's settings; throws for a host that runs without one (`hasFileStore`). */
  storage: () => StorageSettings;
  /**
   * Every origin the file store's links point the browser at, which the CSP allows: none on a
   * host that runs without one. Reads no secret of the store's; throws when a setting it reads is
   * missing or malformed.
   */
  fileOrigins: () => string[];
  /**
   * Whether the host runs a file store: false when its driver setting says `NO_FILE_STORE` or
   * is unset.
   */
  hasFileStore: () => boolean;
  liveSync: LiveSyncConfig;
  /**
   * What an error names each driver's setting by: the variable a host reads it from, whatever
   * its name, else its key here when the config file sets it.
   */
  driverSettings: () => { db: string; storage: string; realtime: string };
  /**
   * What a bundler writes in at build: the settings read at build into the server's code, and of
   * those only the base path and the language (`PUBLIC_AT_BUILD`) into the browser's.
   */
  writtenAtBuild: () => BuildDefines;
};

/**
 * The settings read at build that the browser's code reads: the global error page's base path
 * and language, which every URL of the app and every page's `<html lang>` show anyway. The rest
 * reach a page in its HTML, which the site password covers, never in a script file, which below a
 * host's path it may not.
 */
const PUBLIC_AT_BUILD = ["basePath", "site.language"] as const;

/** The settings `sources` give, read when asked, each checked by its rule. */
export function defineCopypasteConfig(sources: CopypasteSources): CopypasteConfig {
  const build = {
    basePath: sources.basePath,
    "site.name": sources.site.name ?? UNSET,
    "site.language": sources.site.language ?? UNSET,
    "site.brand.light": sources.site.brand?.light ?? UNSET,
    "site.brand.dark": sources.site.brand?.dark ?? UNSET,
    "site.legal.privacy": sources.site.legal?.privacy ?? UNSET,
    "site.legal.terms": sources.site.legal?.terms ?? UNSET,
    "site.url": sources.site.url,
    "site.deploymentId": sources.site.deploymentId,
    "site.abuseEmail": sources.site.abuseEmail ?? UNSET,
    "supabase.url": sources.supabase?.url ?? UNSET,
    "supabase.publishableKey": sources.supabase?.publishableKey ?? UNSET,
    [REALTIME_DRIVER_KEY]: sources.liveSync.driver,
    "liveSync.copypaste.url": sources.liveSync.copypaste?.url ?? UNSET,
    "liveSync.stunUrls": sources.liveSync.stunUrls ?? UNSET,
  };
  const at = (key: keyof typeof build) => atBuild(key, build[key]);

  const basePath = () =>
    readSettings({ basePath: optional(at("basePath"), BasePath) }).basePath ?? "";
  // What the page is given as set: it checks each where it uses it, live sync being an enhancement.
  const raw = (key: keyof typeof build) => at(key).read().value || undefined;
  const supabase = () => readSupabase(sources.supabase, at("supabase.url"));
  const abuseEmail = () => readSettings({ email: optional(at("site.abuseEmail"), Email) }).email;
  const siteName = () => readSettings({ name: optional(at("site.name"), SiteName) }).name;
  const brand = () => readBrand({ light: at("site.brand.light"), dark: at("site.brand.dark") });
  const legalLinks = (): LegalLinks => {
    const read = readSettings(
      Object.fromEntries(
        LEGAL_LINK_KINDS.map((kind) => [kind, optional(at(`site.legal.${kind}`), LegalUrl)]),
      ),
    );
    return Object.fromEntries(
      LEGAL_LINK_KINDS.flatMap((kind) => (read[kind] ? [[kind, read[kind]]] : [])),
    );
  };
  const language = () =>
    readSettings({ language: optional(at("site.language"), oneOf(LOCALES)) }).language;

  return {
    basePath,
    defaultLocale: () => language() ?? FALLBACK_LOCALE,
    site: {
      url: () => readSettings({ url: required(at("site.url"), SiteUrl) }).url,
      deploymentId: () => readSettings({ id: optional(at("site.deploymentId"), TEXT) }).id,
      brand,
    },
    clientConfig: () => {
      const [realtimeDriver, supabaseUrl, supabasePublishableKey, realtimeUrl, stunUrls] = [
        raw(REALTIME_DRIVER_KEY),
        raw("supabase.url"),
        raw("supabase.publishableKey"),
        raw("liveSync.copypaste.url"),
        raw("liveSync.stunUrls"),
      ];
      const [name, locale, email, legal] = [siteName(), language(), abuseEmail(), legalLinks()];
      return {
        basePath: basePath(),
        ...(name ? { siteName: name } : {}),
        ...(locale ? { defaultLocale: locale } : {}),
        ...(email ? { abuseEmail: email } : {}),
        ...(Object.keys(legal).length > 0 ? { legalLinks: legal } : {}),
        ...(realtimeDriver ? { realtimeDriver } : {}),
        ...(supabaseUrl ? { supabaseUrl } : {}),
        ...(supabasePublishableKey ? { supabasePublishableKey } : {}),
        ...(realtimeUrl ? { realtimeUrl } : {}),
        ...(stunUrls ? { stunUrls } : {}),
      };
    },
    password: () => readSettings({ password: optional(sources.password, TEXT) }).password,
    cronSecret: () => readSettings({ secret: optional(sources.cronSecret, CronSecret) }).secret,
    log: () => readLog(sources.log, DEFAULT_LOG_SETTINGS.serviceName),
    tracing: () => (sources.tracing ? readTracing(sources.tracing) : null),
    siteLimits: () => {
      const limits = readSiteLimits(sources.limits);
      return hasFileStore(sources.storage) ? limits : withoutFiles(limits);
    },
    databaseSizeLimitBytes: () => readDatabaseSizeLimit(sources.limits.databaseSizeMb),
    fileStorageLimitBytes: () => readFileStorageLimit(sources.limits.fileStorageMb),
    addressBudgets: () => readAddressBudgets(sources.limits),
    db: () => readDb(sources.db, { project: supabase, url: at("supabase.url") }),
    postgresUrl: () => readPostgresUrl(sources.db),
    storage: () => readStorage(sources.storage),
    fileOrigins: () => readFileOrigins(sources.storage),
    hasFileStore: () => hasFileStore(sources.storage),
    liveSync: liveSyncSettings(
      sources.liveSync,
      { driver: at(REALTIME_DRIVER_KEY), copypasteUrl: at("liveSync.copypaste.url") },
      supabase,
    ),
    driverSettings: () => ({
      db: settingName(sources.db.driver.read(), DB_DRIVER_KEY),
      storage: settingName(sources.storage.driver.read(), STORAGE_DRIVER_KEY),
      realtime: settingName(at(REALTIME_DRIVER_KEY).read(), REALTIME_DRIVER_KEY),
    }),
    writtenAtBuild: () => {
      // Checked first, so a build with a malformed one fails there.
      basePath();
      siteName();
      language();
      brand();
      legalLinks();
      abuseEmail();
      readSettings({ stunUrls: optional(at("liveSync.stunUrls"), StunUrls) });
      readSettings({ url: required(build["site.url"], SiteUrl) });
      return writtenAtBuild(build, PUBLIC_AT_BUILD);
    },
  };
}
