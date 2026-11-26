import type { SiteLimits } from "@copypaste/core/limits";
import type { DbDriver } from "@copypaste/db/driver";
import type { StorageDriver } from "@copypaste/storage/driver";
import type { LiveSync } from "./live-sync/live-sync.ts";
import type { ServerLog } from "./log-events.ts";

/**
 * What the API's routes run on, given by the host: each read when a request first needs it, so a
 * route that never reaches one runs without its settings.
 */
export type ServerDeps = {
  db: () => DbDriver;
  /** Where attached files are kept; throws when the store's settings are missing or wrong. */
  storage: () => StorageDriver;
  /** Null when live sync isn't set up: its grant is refused and nothing is announced. */
  liveSync: () => LiveSync | null;
  /** The bearer secret the cleanup's scheduler sends; null refuses every caller. */
  cronSecret: () => string | null;
  /** The limits this site holds clips to, read on each request. */
  siteLimits: () => SiteLimits;
  /** The database size, in bytes, the daily cleanup warns near. */
  databaseSizeLimitBytes: () => number;
  /** What the site's files may hold together, in bytes: an upload past it is `storageFull`. */
  fileStorageLimitBytes: () => number;
  log: ServerLog;
  /** Runs `task` once the response is sent, keeping the request alive till it settles. */
  after: (task: () => Promise<void>) => void;
};
