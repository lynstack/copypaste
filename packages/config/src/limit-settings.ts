import {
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
import { HeaderName, nameOf, optional, readSettings, type Rule, WholeMb } from "./read-settings.ts";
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
  /** The database's size limit, in MB as hosts count them (1,000,000 bytes); unset, none. */
  databaseSizeMb: Source;
  /**
   * What the site's files may hold together, in MB as stores count them (1,000,000 bytes); unset,
   * no limit.
   */
  fileStorageMb: Source;
  /**
   * The request header the host's reverse proxy writes each client's address in, such as
   * `x-forwarded-for`: every amount below needs it.
   */
  clientAddressHeader?: Source;
  /**
   * What one address may register in uploads in a day, in MB (1,000,000 bytes); unset, no limit.
   */
  addressDailyFilesMb?: Source;
  /** What the writes of one address may add to clips in a day, in MB; unset, no limit. */
  addressDailyClipsMb?: Source;
  /** What the saves of one address may write of whole texts in a day, in MB; unset, no limit. */
  addressDailyRewritesMb?: Source;
  /**
   * What one address may be sent of clips in a day (each answer's bytes: the clip, its file
   * names, its history, its text), in MB; unset, no limit, or a share of the site's below when
   * that is set.
   */
  addressDailyReadsMb?: Source;
  /** What every address together may be sent of them in a day, in MB; unset, no cap. */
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

/** A site's default lifetime when its operator lists lifetimes and names no default. */
const implicitDefault = (offered: SiteLimits): Lifetime =>
  offersLifetime(offered, DEFAULT_SITE_LIMITS.defaultLifetime)
    ? DEFAULT_SITE_LIMITS.defaultLifetime
    : fixedDefaultLifetime(offered);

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
 * close to; null when unset: no limit.
 */
export const readDatabaseSizeLimit = (source: Source): number | null =>
  readSettings({ bytes: optional(source, WholeMb) }).bytes;

/** What the site's files may hold together, in bytes; null when unset: no limit. */
export const readFileStorageLimit = (source: Source): number | null =>
  readSettings({ bytes: optional(source, WholeMb) }).bytes;

/**
 * The share of the site's cap on reads one address may take of it, unless the operator sets its
 * own.
 */
const ADDRESS_SHARE_OF_SITE_READS = 0.1;

/**
 * What an address and the site may be sent in a day: with no cap on the site's, an address's as
 * set (null: no limit); with one, an address's as set or else `ADDRESS_SHARE_OF_SITE_READS` of the
 * site's. Throws a `LoggableError` for an address's that reaches the site's: one visitor would
 * close the site to everyone.
 */
function readsADay(
  sources: LimitSources,
  set: { reads: number | null; siteReads: number | null },
): Pick<AddressBudgets, "dailyReadBytes" | "siteDailyReadBytes"> {
  const { reads, siteReads } = set;
  if (siteReads === null) return { dailyReadBytes: reads, siteDailyReadBytes: null };
  if (reads !== null && reads >= siteReads) {
    const address = nameOf(sources.addressDailyReadsMb, "addressDailyReadsMb");
    const site = nameOf(sources.siteDailyReadsMb, "siteDailyReadsMb");
    throw new LoggableError(`${address} must be below ${site}`);
  }
  return {
    dailyReadBytes: reads ?? Math.floor(siteReads * ADDRESS_SHARE_OF_SITE_READS),
    siteDailyReadBytes: siteReads,
  };
}

/**
 * The settings that hold an address to an amount, each by its key in `LimitSources`, in the order
 * an error names the first one set.
 */
const ADDRESS_AMOUNTS = [
  "addressDailyFilesMb",
  "addressDailyClipsMb",
  "addressDailyRewritesMb",
  "addressDailyReadsMb",
  "siteDailyReadsMb",
] as const;

/**
 * What each client address may store and read in a day, and what the site sends them all, each
 * unset holding nothing (`readsADay`); null when none is set, the header named or not. Throws a
 * `LoggableError` for an amount set without the header to read the address from, which would hold
 * every visitor together to it.
 */
export function readAddressBudgets(sources: LimitSources): AddressBudgets | null {
  const set = readSettings({
    header: optional(sources.clientAddressHeader ?? UNSET, HeaderName),
    addressDailyFilesMb: optional(sources.addressDailyFilesMb ?? UNSET, WholeMb),
    addressDailyClipsMb: optional(sources.addressDailyClipsMb ?? UNSET, WholeMb),
    addressDailyRewritesMb: optional(sources.addressDailyRewritesMb ?? UNSET, WholeMb),
    addressDailyReadsMb: optional(sources.addressDailyReadsMb ?? UNSET, WholeMb),
    siteDailyReadsMb: optional(sources.siteDailyReadsMb ?? UNSET, WholeMb),
  });
  const first = ADDRESS_AMOUNTS.find((key) => set[key] !== null);
  if (first === undefined) return null;
  if (set.header === null) {
    const amount = nameOf(sources[first], first);
    const header = nameOf(sources.clientAddressHeader, "clientAddressHeader");
    throw new LoggableError(`${amount} needs ${header}: it is counted by address`);
  }
  return {
    header: set.header,
    dailyFileBytes: set.addressDailyFilesMb,
    dailyClipBytes: set.addressDailyClipsMb,
    dailyRewriteBytes: set.addressDailyRewritesMb,
    ...readsADay(sources, { reads: set.addressDailyReadsMb, siteReads: set.siteDailyReadsMb }),
  };
}
