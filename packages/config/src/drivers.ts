// @copypaste/config/drivers: the database, file store and realtime server the settings choose,
// for a server alone. Each is made when first asked for, so a request loads what it reaches.
import type { DbDriver } from "@copypaste/db/driver";
import { LoggableError } from "@copypaste/logger/exception";
import { signingKeyFrom, type SigningKey } from "@copypaste/protocol/server";
import type { ServerDeps } from "@copypaste/server/api";
import type { RealtimeDriver } from "@copypaste/server/live-sync";
import type { StorageDriver } from "@copypaste/storage/driver";
import type { CopypasteConfig } from "./copypaste-config.ts";
import type { DbDriverName, DbSettings } from "./db-settings.ts";
import type { RealtimeSettings } from "./live-sync-settings.ts";
import type { StorageSettings } from "./storage-settings.ts";

/** A driver's factory, loaded at its first use: a host's `import()` of the driver's subpath. */
type Loader<Settings, Made> = () => Promise<(settings: Settings) => Made>;

/** A loader for each driver of `S`, by its name, given the settings of that driver alone. */
type Loaders<S extends { driver: string }, Made> = {
  [N in S["driver"]]?: Loader<Extract<S, { driver: N }>, Made>;
};

/**
 * The drivers a host installs, by the names its database, file store and realtime driver settings
 * choose among: each loaded only once chosen, so a host lists, installs and loads only those it
 * runs.
 */
export type InstalledDrivers = {
  db: Loaders<DbSettings, DbDriver>;
  storage: Loaders<StorageSettings, StorageDriver>;
  realtime: Loaders<RealtimeSettings, RealtimeDriver>;
};

/**
 * How to make `chosen`'s driver from the loader `installed` lists for it, which it loads only
 * when called. Throws a `LoggableError`, naming the setting and the drivers listed, when none is
 * listed.
 */
function maker<S extends { driver: string }, Made>(
  setting: string,
  installed: Loaders<S, Made>,
  chosen: S,
): () => Promise<Made> {
  // A loader listed by a driver's name takes that driver's settings, which `chosen` is.
  const load = installed[chosen.driver as S["driver"]] as Loader<S, Made> | undefined;
  if (!load) {
    const listed = Object.keys(installed).join(", ") || "none";
    throw new LoggableError(
      `${setting} is ${chosen.driver}, which this host doesn't install (${listed})`,
    );
  }
  return async () => (await load())(chosen);
}

/**
 * A driver made by `make` at its first call, which every later call reuses; a `make` that fails
 * fails that call and every later one, as a module that can't be imported won't be on a retry.
 */
function madeAtFirstCall(make: () => Promise<DbDriver>): DbDriver {
  let made: Promise<DbDriver> | null = null;
  return {
    call: async (fn, args) => {
      made ??= make();
      return (await made).call(fn, args);
    },
  };
}

/**
 * A store made by `make` at its first call, which every later call reuses, pointing the browser
 * at `browserOrigins` without making it. One that can't be made fails every call but
 * `deleteObjects`, which resolves with every key, none deleted, as `StorageDriver` owes.
 */
function storeMadeAtFirstCall(
  make: () => Promise<StorageDriver>,
  browserOrigins: string[],
): StorageDriver {
  let made: Promise<StorageDriver> | null = null;
  const store = () => (made ??= make());
  return {
    directUpload: async (...args) => (await store()).directUpload(...args),
    downloadUrl: async (...args) => (await store()).downloadUrl(...args),
    objectSize: async (...args) => (await store()).objectSize(...args),
    copyObject: async (...args) => (await store()).copyObject(...args),
    deleteObjects: async (keys) => {
      const loaded = await store().catch(() => null);
      return loaded ? loaded.deleteObjects(keys) : keys;
    },
    browserOrigins: () => browserOrigins,
  };
}

/** What the settings choose, made from them. */
export type Drivers = {
  /**
   * The database, made once per driver and kept with its client (a pool for `postgres`); its
   * settings and its being installed are checked here, its module loaded at its first call.
   */
  db: () => DbDriver;
  /**
   * The file store, its settings read and its being installed checked on each call, its module
   * loaded at its first call to the store; `browserOrigins` reads the settings alone. Null for a
   * host whose driver setting says it runs without one (`NO_FILE_STORE`) or is unset.
   */
  storage: () => StorageDriver | null;
  /**
   * The realtime server the app's server announces through, its settings read and its being
   * installed checked on each call, its module loaded at its first broadcast.
   */
  realtime: () => RealtimeDriver;
  /** The key live-sync tokens are signed with, read once. */
  signingKey: () => SigningKey;
};

/**
 * The drivers `config` chooses, of those `installed`. Throws, when one is asked for, if its
 * settings are missing or the host doesn't install it.
 */
export function createDrivers(config: CopypasteConfig, installed: InstalledDrivers): Drivers {
  const dbs = new Map<DbDriverName, DbDriver>();
  let signingKey: SigningKey | null = null;
  return {
    db: () => {
      const chosen = config.db();
      const setting = config.driverSettings().db;
      const make = maker<DbSettings, DbDriver>(setting, installed.db, chosen);
      const made = dbs.get(chosen.driver) ?? madeAtFirstCall(make);
      dbs.set(chosen.driver, made);
      return made;
    },
    storage: () => {
      if (!config.hasFileStore()) return null;
      const chosen = config.storage();
      const setting = config.driverSettings().storage;
      const make = maker<StorageSettings, StorageDriver>(setting, installed.storage, chosen);
      return storeMadeAtFirstCall(make, chosen.browserOrigins);
    },
    realtime: () => {
      const chosen = config.liveSync.realtime();
      const setting = config.driverSettings().realtime;
      const make = maker<RealtimeSettings, RealtimeDriver>(setting, installed.realtime, chosen);
      return { broadcast: async (...args) => (await make()).broadcast(...args) };
    },
    signingKey: () => {
      signingKey ??= signingKeyFrom(config.liveSync.signingJwk());
      return signingKey;
    },
  };
}

/**
 * What the API's routes run on (`ServerDeps`) that the settings give: all but the host's log and
 * its way to run work after a response. Live sync is off for a host whose driver setting says
 * so (`NO_LIVE_SYNC`) or is unset; on with a secret missing, it throws where that secret is read.
 * The file store is none for a host whose driver setting says so (`Drivers.storage`).
 */
export function serverDeps(
  config: CopypasteConfig,
  drivers: Drivers,
): Pick<
  ServerDeps,
  | "db"
  | "storage"
  | "liveSync"
  | "cronSecret"
  | "siteLimits"
  | "databaseSizeLimitBytes"
  | "fileStorageLimitBytes"
  | "addressBudgets"
> {
  const liveSync = {
    signingKey: drivers.signingKey,
    topicSecret: config.liveSync.topicSecret,
    driver: drivers.realtime,
  };
  return {
    db: drivers.db,
    storage: drivers.storage,
    liveSync: () => (config.liveSync.on() ? liveSync : null),
    cronSecret: config.cronSecret,
    siteLimits: config.siteLimits,
    databaseSizeLimitBytes: config.databaseSizeLimitBytes,
    fileStorageLimitBytes: config.fileStorageLimitBytes,
    addressBudgets: config.addressBudgets,
  };
}
