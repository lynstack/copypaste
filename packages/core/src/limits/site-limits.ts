import { MAX_CRDT_STATE_BYTES, sealedBase64Bytes, sealedFileBytes } from "./clip-limits.ts";
import { MAX_CLIP_LINKS_OF_A_KIND } from "./key-slots.ts";
import type { LinkKind } from "../clip/access.ts";

/** A clip's lifetime in minutes; null keeps it while in use. */
export type Lifetime = number | null;

/**
 * What a site's operator sets (`@copypaste/config`), each within `SITE_LIMIT_BOUNDS` and checked
 * together by `siteLimitsProblems`. The server holds clips to them and tells its clients
 * (`GET /api/settings`, a clip's load), so no client builds them in.
 */
export type SiteLimits = {
  /** UTF-8 bytes of a clip's text: the plaintext, whether or not the clip is encrypted. */
  maxTextBytes: number;
  /** Plaintext bytes of one file. */
  maxFileBytes: number;
  /**
   * Files a clip holds, uploads in progress counted; `NO_FILES` on a site with no file store,
   * which no operator sets by hand (`takesFiles`).
   */
  maxFiles: number;
  /**
   * The lifetimes a new clip may take, and its creator may give it later, in the order offered,
   * at least one of them fixed.
   */
  lifetimes: readonly Lifetime[];
  /** What a new clip takes unless it asks for another: one of `lifetimes`. */
  defaultLifetime: Lifetime;
  /** Days a clip kept while in use lasts after it was last opened or written. */
  keptWhileUsedDays: number;
  /** Days a file lasts after its upload completes, whatever its clip's lifetime. */
  fileLifetimeDays: number;
  /** Devices syncing one clip live; more still open and save it, without live sync. */
  maxLiveDevices: number;
  /** Read-only links one clip holds. */
  maxReadLinks: number;
  /** Write-only links one clip holds. */
  maxWriteLinks: number;
};

/** A site's `maxFiles` when it has no file store: below `SITE_LIMIT_BOUNDS.maxFiles`. */
export const NO_FILES = 0;

/**
 * Whether a site of `limits` takes files: false on one with no file store, which refuses every
 * upload and download (`filesOff`) and whose clients offer none.
 */
export const takesFiles = (limits: Pick<SiteLimits, "maxFiles">): boolean =>
  limits.maxFiles !== NO_FILES;

/**
 * `limits` as a site with no file store tells them: its operator's, holding clips to no files.
 * A server whose `storage` gives none tells these, so its clients offer no file it would refuse.
 */
export const withoutFiles = (limits: SiteLimits): SiteLimits => ({ ...limits, maxFiles: NO_FILES });

const MAX_LINKS_OF = {
  read: "maxReadLinks",
  write: "maxWriteLinks",
} as const satisfies Record<LinkKind, keyof SiteLimits>;

/** The links of `kind` that `limits` let one clip hold. */
export const maxLinksOfKind = (
  limits: Pick<SiteLimits, (typeof MAX_LINKS_OF)[LinkKind]>,
  kind: LinkKind,
): number => limits[MAX_LINKS_OF[kind]];

const DAY_MINUTES = 24 * 60;
const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/** The limits of a site whose operator sets none. */
export const DEFAULT_SITE_LIMITS: SiteLimits = {
  maxTextBytes: 512 * KB,
  maxFileBytes: 10 * MB,
  maxFiles: 10,
  lifetimes: [15, 60, DAY_MINUTES, 7 * DAY_MINUTES, null],
  defaultLifetime: 15,
  keptWhileUsedDays: 7,
  fileLifetimeDays: 2,
  maxLiveDevices: 10,
  maxReadLinks: 1,
  maxWriteLinks: 1,
};

/**
 * The least and most an operator may set, inclusive. The text's most still fits one request
 * (`MAX_REQUEST_BODY_BYTES`) at its worst: plain text whose JSON escapes take six bytes a
 * character, its CRDT state left out. A file's is what one upload to S3 takes. The database's
 * checks are these ceilings (`packages/db/migrations`), so a setting never needs a migration.
 */
export const SITE_LIMIT_BOUNDS = {
  maxTextBytes: { min: 1 * KB, max: 640 * KB },
  maxFileBytes: { min: 1 * MB, max: 4 * GB },
  maxFiles: { min: 1, max: 100 },
  lifetimeMinutes: { min: 1, max: 365 * DAY_MINUTES },
  keptWhileUsedDays: { min: 1, max: 365 },
  fileLifetimeDays: { min: 1, max: 365 },
  maxLiveDevices: { min: 1, max: 100 },
  maxReadLinks: { min: 1, max: MAX_CLIP_LINKS_OF_A_KIND },
  maxWriteLinks: { min: 1, max: MAX_CLIP_LINKS_OF_A_KIND },
} as const satisfies Record<string, { min: number; max: number }>;

type Bounded = keyof typeof SITE_LIMIT_BOUNDS;

/** Whether `value` is a whole number within `SITE_LIMIT_BOUNDS[key]`. */
export function withinBounds(key: Bounded, value: number): boolean {
  const { min, max } = SITE_LIMIT_BOUNDS[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

/**
 * The most text any site stores, encrypted: what the API's schema and the database take before
 * a route holds it to the site's own `maxTextBytes`.
 */
export const MAX_STORED_TEXT_BYTES = sealedBase64Bytes(SITE_LIMIT_BOUNDS.maxTextBytes.max);

/** A clip's CRDT state may take this many times its text's limit: the rest is its history. */
export const CRDT_STATE_PER_TEXT = 4;
/**
 * The CRDT state any site keeps, however little text it takes: a short text edited for long has a
 * history many times its size. Sealed, it is over `FOLD_AFTER_BYTES`, so a device folds a clip's
 * updates before their cap refuses one.
 */
export const LEAST_CRDT_STATE_BYTES = 256 * KB;

/**
 * Bytes of a clip's CRDT state before encryption on a site of `limits`: past it, a client saves
 * the text without its state, which is seeded anew.
 */
export const maxCrdtStateBytes = ({ maxTextBytes }: Pick<SiteLimits, "maxTextBytes">): number =>
  Math.min(
    MAX_CRDT_STATE_BYTES,
    Math.max(LEAST_CRDT_STATE_BYTES, CRDT_STATE_PER_TEXT * maxTextBytes),
  );

/**
 * The stored size of `maxCrdtStateBytes`, encrypted or not: the server takes no larger state from
 * a save, nor more updates past a clip's state, one or all together.
 */
export const maxStoredCrdtStateBytes = (limits: Pick<SiteLimits, "maxTextBytes">): number =>
  sealedBase64Bytes(maxCrdtStateBytes(limits));

/** The largest file any site stores, encrypted: the database's and the bucket's ceiling. */
export const MAX_STORED_FILE_BYTES = sealedFileBytes(SITE_LIMIT_BOUNDS.maxFileBytes.max);

/** The longest fixed lifetime `limits` offer: the cap on any expiry, counted from now. */
export const longestLifetime = (limits: SiteLimits): number =>
  Math.max(...limits.lifetimes.filter((lifetime) => lifetime !== null));

/** `limits`' default lifetime when it is fixed, else the shortest fixed one offered. */
export const fixedDefaultLifetime = (limits: SiteLimits): number =>
  limits.defaultLifetime ?? Math.min(...limits.lifetimes.filter((lifetime) => lifetime !== null));

/** Whether `limits` offer `lifetime` to a new clip, or to one changing whether it is kept. */
export const offersLifetime = (limits: SiteLimits, lifetime: Lifetime): boolean =>
  limits.lifetimes.includes(lifetime);

/**
 * Minutes left below which an open or a write renews a clip kept while in use, so a clip used all
 * day has its expiry rewritten at most once a day: its window less a day, or less half of it when
 * shorter. The database restates it (`kept_while_used_renew_below` in SQL; a test reads both).
 */
export const keptWhileUsedRenewBelowMinutes = (keptWhileUsedDays: number): number => {
  const window = keptWhileUsedDays * DAY_MINUTES;
  return window - Math.min(DAY_MINUTES, window / 2);
};

/** The limits that are one number each, bounded by `SITE_LIMIT_BOUNDS`. */
const BOUNDED_FIELDS = [
  "maxTextBytes",
  "maxFileBytes",
  "maxFiles",
  "keptWhileUsedDays",
  "fileLifetimeDays",
  "maxLiveDevices",
  "maxReadLinks",
  "maxWriteLinks",
] as const satisfies readonly (keyof SiteLimits & Bounded)[];

/** What is wrong with a list of lifetimes offered, each a phrase after its name ("must …"). */
export function lifetimesProblems(lifetimes: readonly Lifetime[]): string[] {
  const problems: string[] = [];
  const fixed = lifetimes.filter((lifetime) => lifetime !== null);
  const { min, max } = SITE_LIMIT_BOUNDS.lifetimeMinutes;
  if (fixed.some((minutes) => !withinBounds("lifetimeMinutes", minutes))) {
    problems.push(`must each be ${min} minute to ${max / DAY_MINUTES} days`);
  }
  if (fixed.length === 0) problems.push("must hold at least one that expires");
  if (new Set(lifetimes).size !== lifetimes.length) problems.push("must not repeat");
  return problems;
}

/**
 * What is wrong with `limits`, each as a phrase naming its field ("maxFiles must be …"); none
 * when they hold, `maxFiles` as an operator may set it or as a site with no file store has it
 * (`NO_FILES`). The config and the clients that read them from the server both check so.
 */
export function siteLimitsProblems(limits: SiteLimits): string[] {
  const problems: string[] = [];
  for (const field of BOUNDED_FIELDS) {
    const { min, max } = SITE_LIMIT_BOUNDS[field];
    const noFiles = field === "maxFiles" && !takesFiles(limits);
    if (!noFiles && !withinBounds(field, limits[field])) {
      problems.push(`${field} must be a whole number ${min}–${max}`);
    }
  }
  problems.push(...lifetimesProblems(limits.lifetimes).map((problem) => `lifetimes ${problem}`));
  if (!offersLifetime(limits, limits.defaultLifetime)) {
    problems.push("defaultLifetime must be one of lifetimes");
  }
  return problems;
}

/** Minutes in each unit a lifetime's name may use. */
const UNIT_MINUTES = { d: DAY_MINUTES, h: 60, m: 1 } as const;
type LifetimeUnit = keyof typeof UNIT_MINUTES;

/** What names a clip kept while in use, where a lifetime is named. */
export const KEPT_WHILE_USED_NAME = "in-use";

/**
 * A lifetime as a person or an operator names it: "15m", "1h", "7d", or "in-use" for one kept
 * while in use; in the largest unit that divides it.
 */
export function lifetimeName(lifetime: Lifetime): string {
  if (lifetime === null) return KEPT_WHILE_USED_NAME;
  const unit = (["d", "h"] as const).find((u) => lifetime % UNIT_MINUTES[u] === 0) ?? "m";
  return `${lifetime / UNIT_MINUTES[unit]}${unit}`;
}

/**
 * The lifetime `name` spells ("90m", "2h", "7d", "in-use"); undefined when it spells none. Any
 * whole count of a unit is read, whether or not a site offers it.
 */
export function parseLifetime(name: string): Lifetime | undefined {
  if (name === KEPT_WHILE_USED_NAME) return null;
  const match = /^([1-9]\d*)([dhm])$/.exec(name);
  if (!match) return undefined;
  return Number(match[1]) * UNIT_MINUTES[match[2] as LifetimeUnit];
}
