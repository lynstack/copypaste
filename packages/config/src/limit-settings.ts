import {
  DEFAULT_ADDRESS_DAILY_CLIP_BYTES,
  DEFAULT_ADDRESS_DAILY_FILE_BYTES,
  DEFAULT_ADDRESS_DAILY_READ_BYTES,
  DEFAULT_ADDRESS_DAILY_REWRITE_BYTES,
  DEFAULT_DATABASE_SIZE_LIMIT_BYTES,
  DEFAULT_FILE_STORAGE_LIMIT_BYTES,
  DEFAULT_SITE_LIMITS,
  fixedDefaultLifetime,
  lifetimesProblems,
  offersLifetime,
  parseLifetime,
  SITE_LIMIT_BOUNDS,
  withinBounds,
  type AddressBudgets,
  type Lifetime,
  type SiteLimits,
} from "@copypaste/core/limits";
import { LoggableError } from "@copypaste/logger/exception";
import * as v from "valibot";
import { optional, readSettings, type Rule } from "./read-settings.ts";
import { UNSET, type Source } from "./source.ts";

/** Where the limits an operator sets come from: each unset takes `DEFAULT_SITE_LIMITS`'. */
export type LimitSources = {
  /** A clip's text, in KB (1024 bytes). */
  maxTextKb: Source;
  /** One file, in MB (1024 × 1024 bytes). */
  maxFileMb: Source;
  maxFiles: Source;
  /** The lifetimes offered, by name and comma-separated: "15m,1h,1d,7d,in-use". */
  lifetimes: Source;
  /** One of the lifetimes, by name; unset, the default's when offered, else the shortest. */
  defaultLifetime: Source;
  keptWhileUsedDays: Source;
  fileLifetimeDays: Source;
  maxLiveDevices: Source;
  maxReadLinks: Source;
  maxWriteLinks: Source;
  /** The database's size limit, in MB as hosts count them (1,000,000 bytes). */
  databaseSizeMb: Source;
  /** What the site's files may hold together, in MB as stores count them (1,000,000 bytes). */
  fileStorageMb: Source;
  /**
   * The request header the host's reverse proxy writes each client's address in, such as
   * `x-forwarded-for`; unset or left out, the site holds no address to a daily budget.
   */
  clientAddressHeader?: Source;
  /** What one address may register in uploads in a day, in MB (1,000,000 bytes). */
  addressDailyFilesMb?: Source;
  /** What the writes of one address may add to clips in a day, in MB (1,000,000 bytes). */
  addressDailyClipsMb?: Source;
  /** What the saves of one address may write of whole texts in a day, in MB (1,000,000 bytes). */
  addressDailyRewritesMb?: Source;
  /** What one address may be sent of clips' text in a day, in MB (1,000,000 bytes). */
  addressDailyReadsMb?: Source;
  /** What every address together may be sent of it in a day, in MB; unset, no cap. */
  siteDailyReadsMb?: Source;
};

const KB = 1024;
const MB = 1024 * KB;

/** A whole number of `unit` bytes (or of a count, `unit` 1) within `SITE_LIMIT_BOUNDS[key]`. */
const bounded = (key: keyof typeof SITE_LIMIT_BOUNDS, unit = 1): Rule<number> => {
  const { min, max } = SITE_LIMIT_BOUNDS[key];
  return v.pipe(
    v.string(),
    v.transform((text) => (/^\d+$/.test(text) ? Number(text) * unit : Number.NaN)),
    v.check(
      (value) => withinBounds(key, value),
      `must be a whole number from ${min / unit} to ${max / unit}`,
    ),
  );
};

const LIFETIME_EXAMPLE = "15m, 1h, 7d or in-use";

/** A lifetime, boxed: "in-use" is null, which a setting unset reads as too. */
const OneLifetime: Rule<{ lifetime: Lifetime }> = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    const lifetime = parseLifetime(dataset.value);
    if (lifetime !== undefined) return { lifetime };
    addIssue({ message: `must be a lifetime such as ${LIFETIME_EXAMPLE}` });
    return NEVER;
  }),
);

const Lifetimes: Rule<Lifetime[]> = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    const read = dataset.value.split(",").map((name) => parseLifetime(name.trim()));
    const lifetimes = read.filter((lifetime) => lifetime !== undefined);
    if (lifetimes.length < read.length) {
      addIssue({ message: `must list lifetimes such as ${LIFETIME_EXAMPLE}, comma-separated` });
      return NEVER;
    }
    const problems = lifetimesProblems(lifetimes);
    for (const message of problems) addIssue({ message });
    return problems.length > 0 ? NEVER : lifetimes;
  }),
);

/** A size in whole MB as hosts count them (1,000,000 bytes), 1 or more, as bytes. */
const WholeMb: Rule<number> = v.pipe(
  v.string(),
  v.regex(/^[1-9]\d*$/, "must be a whole number of MB, 1 or more"),
  v.transform((text) => Number(text) * 1_000_000),
);

/** A site's default lifetime when its operator lists lifetimes and names no default. */
const implicitDefault = (offered: SiteLimits): Lifetime =>
  offersLifetime(offered, DEFAULT_SITE_LIMITS.defaultLifetime)
    ? DEFAULT_SITE_LIMITS.defaultLifetime
    : fixedDefaultLifetime(offered);

/** The name of the variable `source` reads, or `key` for one read from none, or left out. */
const nameOf = (source: Source | undefined, key: string) => source?.read().label ?? key;

/**
 * The limits the operator sets, each unset taking `DEFAULT_SITE_LIMITS`'; throws a
 * `LoggableError`, naming each variable, for one malformed or out of its bounds, or a default
 * lifetime not offered.
 */
export function readSiteLimits(sources: LimitSources): SiteLimits {
  const set = readSettings({
    maxTextBytes: optional(sources.maxTextKb, bounded("maxTextBytes", KB)),
    maxFileBytes: optional(sources.maxFileMb, bounded("maxFileBytes", MB)),
    maxFiles: optional(sources.maxFiles, bounded("maxFiles")),
    lifetimes: optional(sources.lifetimes, Lifetimes),
    defaultLifetime: optional(sources.defaultLifetime, OneLifetime),
    keptWhileUsedDays: optional(sources.keptWhileUsedDays, bounded("keptWhileUsedDays")),
    fileLifetimeDays: optional(sources.fileLifetimeDays, bounded("fileLifetimeDays")),
    maxLiveDevices: optional(sources.maxLiveDevices, bounded("maxLiveDevices")),
    maxReadLinks: optional(sources.maxReadLinks, bounded("maxReadLinks")),
    maxWriteLinks: optional(sources.maxWriteLinks, bounded("maxWriteLinks")),
  });
  const defaults = DEFAULT_SITE_LIMITS;
  const lifetimes = set.lifetimes ?? defaults.lifetimes;
  const offered = { ...defaults, lifetimes, defaultLifetime: null };
  const defaultLifetime = set.defaultLifetime
    ? set.defaultLifetime.lifetime
    : implicitDefault(offered);
  if (!offersLifetime(offered, defaultLifetime)) {
    const lifetimesName = nameOf(sources.lifetimes, "lifetimes");
    throw new LoggableError(
      `${nameOf(sources.defaultLifetime, "defaultLifetime")} must be one of ${lifetimesName}`,
    );
  }
  return {
    maxTextBytes: set.maxTextBytes ?? defaults.maxTextBytes,
    maxFileBytes: set.maxFileBytes ?? defaults.maxFileBytes,
    maxFiles: set.maxFiles ?? defaults.maxFiles,
    lifetimes,
    defaultLifetime,
    keptWhileUsedDays: set.keptWhileUsedDays ?? defaults.keptWhileUsedDays,
    fileLifetimeDays: set.fileLifetimeDays ?? defaults.fileLifetimeDays,
    maxLiveDevices: set.maxLiveDevices ?? defaults.maxLiveDevices,
    maxReadLinks: set.maxReadLinks ?? defaults.maxReadLinks,
    maxWriteLinks: set.maxWriteLinks ?? defaults.maxWriteLinks,
  };
}

/**
 * The database's size limit, in bytes, which the daily cleanup warns near and no clip is made
 * close to; unset, Supabase Free's.
 */
export const readDatabaseSizeLimit = (source: Source): number =>
  readSettings({ bytes: optional(source, WholeMb) }).bytes ?? DEFAULT_DATABASE_SIZE_LIMIT_BYTES;

/** What the site's files may hold together, in bytes; unset, `DEFAULT_FILE_STORAGE_LIMIT_BYTES`. */
export const readFileStorageLimit = (source: Source): number =>
  readSettings({ bytes: optional(source, WholeMb) }).bytes ?? DEFAULT_FILE_STORAGE_LIMIT_BYTES;

/** A request header's name, read in lower case as `Headers` gives it. */
const HeaderName: Rule<string> = v.pipe(
  v.string(),
  v.regex(/^[A-Za-z0-9-]+$/, "must be a request header's name, such as x-forwarded-for"),
  v.toLowerCase(),
);

/**
 * The share of the site's cap on reads one address may take of it, unless the operator sets more.
 */
const ADDRESS_SHARE_OF_SITE_READS = 0.1;

/**
 * What an address and the site may be sent in a day: an address's unset, its default or, where
 * lower, `ADDRESS_SHARE_OF_SITE_READS` of the site's. Throws a `LoggableError` for an address's
 * that reaches the site's: one visitor would close the site to everyone.
 */
function readsADay(
  sources: LimitSources,
  set: { reads: number | null; siteReads: number | null },
): Pick<AddressBudgets, "dailyReadBytes" | "siteDailyReadBytes"> {
  const { reads, siteReads } = set;
  if (siteReads === null) {
    return {
      dailyReadBytes: reads ?? DEFAULT_ADDRESS_DAILY_READ_BYTES,
      siteDailyReadBytes: null,
    };
  }
  if (reads !== null && reads >= siteReads) {
    const address = nameOf(sources.addressDailyReadsMb, "addressDailyReadsMb");
    const site = nameOf(sources.siteDailyReadsMb, "siteDailyReadsMb");
    throw new LoggableError(`${address} must be below ${site}`);
  }
  const share = Math.floor(siteReads * ADDRESS_SHARE_OF_SITE_READS);
  return {
    dailyReadBytes: reads ?? Math.min(DEFAULT_ADDRESS_DAILY_READ_BYTES, share),
    siteDailyReadBytes: siteReads,
  };
}

/**
 * What each client address may store and read in a day, each amount unset taking its default, and
 * what the site sends them all (unset: no cap; `readsADay`); null for a host that names no header
 * to read the address from, whatever amounts it sets an address. Throws a `LoggableError` for a cap
 * on the site's reads without that header, as it would hold nothing.
 */
export function readAddressBudgets(sources: LimitSources): AddressBudgets | null {
  const set = readSettings({
    header: optional(sources.clientAddressHeader ?? UNSET, HeaderName),
    files: optional(sources.addressDailyFilesMb ?? UNSET, WholeMb),
    clips: optional(sources.addressDailyClipsMb ?? UNSET, WholeMb),
    rewrites: optional(sources.addressDailyRewritesMb ?? UNSET, WholeMb),
    reads: optional(sources.addressDailyReadsMb ?? UNSET, WholeMb),
    siteReads: optional(sources.siteDailyReadsMb ?? UNSET, WholeMb),
  });
  if (set.header === null) {
    if (set.siteReads === null) return null;
    const siteReads = nameOf(sources.siteDailyReadsMb, "siteDailyReadsMb");
    const header = nameOf(sources.clientAddressHeader, "clientAddressHeader");
    throw new LoggableError(`${siteReads} needs ${header}: reads are counted by address`);
  }
  return {
    header: set.header,
    dailyFileBytes: set.files ?? DEFAULT_ADDRESS_DAILY_FILE_BYTES,
    dailyClipBytes: set.clips ?? DEFAULT_ADDRESS_DAILY_CLIP_BYTES,
    dailyRewriteBytes: set.rewrites ?? DEFAULT_ADDRESS_DAILY_REWRITE_BYTES,
    ...readsADay(sources, set),
  };
}
