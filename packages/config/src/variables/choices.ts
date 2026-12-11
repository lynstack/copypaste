import { NO_LIVE_SYNC, type RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import type { DbDriverName } from "../db-settings.ts";
import { NO_FILE_STORE, type StorageDriverName } from "../storage-settings.ts";

/** The package managers a host may be installed with; a host in the workspace takes pnpm. */
export const PACKAGE_MANAGERS = ["npm", "pnpm"] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

/**
 * What decides which variables a host reads: the drivers it installs (no storage driver: it
 * takes no files; no realtime driver: it runs without live sync), whether it sits in this
 * repository's workspace (whose scripts read a few of their own), how it runs its scripts, and
 * whether it runs on Vercel and nowhere else, whose proxy's headers are known.
 */
export type HostChoices = {
  db: readonly DbDriverName[];
  storage: readonly StorageDriverName[];
  realtime: readonly RealtimeDriverName[];
  workspace: boolean;
  packageManager: PackageManager;
  onVercelAlone: boolean;
};

/** The axes one of whose drivers is the default: a host installing it leaves its setting unset. */
type DriverAxis = "db";

/** Whether a host of some choices reads a variable, or is shown a line of its comment. */
export type ChoicesMatch = (choices: HostChoices) => boolean;

export const not =
  (match: ChoicesMatch): ChoicesMatch =>
  (choices) =>
    !match(choices);

export const inWorkspace: ChoicesMatch = (choices) => choices.workspace;
export const outsideWorkspace: ChoicesMatch = not(inWorkspace);

/** Whether the host runs its scripts with `packageManager`. */
export const runsWith =
  (packageManager: PackageManager): ChoicesMatch =>
  (choices) =>
    choices.packageManager === packageManager;

export const dbOn = (driver: DbDriverName) => (choices: HostChoices) => choices.db.includes(driver);

export const storageOn = (driver: StorageDriverName) => (choices: HostChoices) =>
  choices.storage.includes(driver);

export const realtimeOn = (driver: RealtimeDriverName) => (choices: HostChoices) =>
  choices.realtime.includes(driver);

/** Whether the host takes files: it installs a storage driver. */
export const withFiles: ChoicesMatch = (choices) => choices.storage.length > 0;

/** Whether the host runs live sync: it installs a realtime driver. */
export const withLiveSync: ChoicesMatch = (choices) => choices.realtime.length > 0;

/** Whether the host reaches a Supabase project: its database's REST API, or its Realtime. */
export const onSupabaseProject = (choices: HostChoices) =>
  dbOn("postgrest")(choices) || realtimeOn("supabase")(choices);

/** What of a Supabase project's the host runs: its database's API, its Realtime, both or none. */
export function supabaseParts(choices: HostChoices): "both" | "db" | "realtime" | "none" {
  const db = dbOn("postgrest")(choices);
  const realtime = realtimeOn("supabase")(choices);
  if (db && realtime) return "both";
  if (db) return "db";
  return realtime ? "realtime" : "none";
}

/**
 * The value of an axis's driver setting: empty, keeping the default, when the host installs
 * `byDefault`; else the first driver it installs, which it must name; empty when it installs none.
 */
export const chosenDriver =
  <A extends DriverAxis>(axis: A, byDefault: HostChoices[A][number]) =>
  (choices: HostChoices): string => {
    const installed: readonly string[] = choices[axis];
    return installed.includes(byDefault) ? "" : (installed[0] ?? "");
  };

/**
 * The value of the realtime driver setting: the first realtime driver the host installs, which
 * it must name, as no driver is the default; `NO_LIVE_SYNC`, said rather than left unset, for a
 * host that installs none.
 */
export const chosenRealtime = (choices: HostChoices): string => choices.realtime[0] ?? NO_LIVE_SYNC;

/**
 * The value of the storage driver setting: the first storage driver the host installs, which it
 * must name, as no driver is the default; `NO_FILE_STORE`, said rather than left unset, for a
 * host that installs none.
 */
export const chosenStorage = (choices: HostChoices): string => choices.storage[0] ?? NO_FILE_STORE;

/**
 * The header the host's proxy writes each client's address in: Vercel's, where the host runs
 * nowhere else; empty, for its operator to name, behind a proxy of their own.
 */
export const knownAddressHeader = (choices: HostChoices): string =>
  choices.onVercelAlone ? "x-forwarded-for" : "";
