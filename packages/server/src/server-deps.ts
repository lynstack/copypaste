import type { AddressBudgets, SiteLimits } from "@copypaste/core/limits";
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
  /**
   * Where attached files are kept; throws when the store's settings are missing or wrong. Null
   * on a host that runs without a file store: every upload and download is refused
   * (`requireFileStore`) and no object is deleted. Such a host's `siteLimits` are its limits
   * `withoutFiles`, as `@copypaste/config` gives them, so its clients offer no file.
   */
  storage: () => StorageDriver | null;
  /** Null when live sync isn't set up: its grant is refused and nothing is announced. */
  liveSync: () => LiveSync | null;
  /** The bearer secret the cleanup's scheduler sends; null refuses every caller. */
  cronSecret: () => string | null;
  /** The limits this site holds clips to, read on each request. */
  siteLimits: () => SiteLimits;
  /**
   * The database's size limit, in bytes: the daily cleanup warns near it, and no clip is created
   * once the database holds `DATABASE_FULL_SHARE` of it (`siteFull`). Null: neither, at any size.
   */
  databaseSizeLimitBytes: () => number | null;
  /**
   * What the site's files may hold together, in bytes: an upload past it is `storageFull`, and the
   * daily cleanup warns near it. Null: neither, whatever they hold.
   */
  fileStorageLimitBytes: () => number | null;
  /**
   * What each client address may store in a day (`budgetOf`), past which its uploads, the writes
   * that grow a clip and the saves of a whole text are refused (`addressBudgetSpent`), and what
   * it and the site may be sent of clips' text (`readBudgetOf`; `addressReadsSpent`,
   * `siteReadsSpent`), each amount null where the host sets none. Left out or null on a host that
   * sets no amount: no address is read, and nothing is held to one.
   */
  addressBudgets?: () => AddressBudgets | null;
  log: ServerLog;
  /** Runs `task` once the response is sent, keeping the request alive till it settles. */
  after: (task: () => Promise<void>) => void;
};
