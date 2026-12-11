import type { DbDriver } from "./db-driver.ts";

/**
 * Deletes expired clips, file rows, kept requests and the address budgets of days gone by
 * (`reclaim_expired`, its batch as pg_cron runs it); returns how many clips it deleted.
 */
export async function reclaimExpired(db: DbDriver): Promise<number> {
  const data = await db.call("reclaim_expired", {});
  return data;
}

/** How many bytes the database takes (`database_size_bytes`). */
export async function databaseSizeBytes(db: DbDriver): Promise<number> {
  const data = await db.call("database_size_bytes", {});
  return data;
}

/** The bytes the site's files take in the store as its limit counts them (`file_storage_bytes`). */
export async function fileStorageBytes(db: DbDriver): Promise<number> {
  const data = await db.call("file_storage_bytes", {});
  return data;
}

/**
 * Claims up to `limit` queued objects whose deletion is due, oldest first, for the caller to
 * delete from storage and then forget: a confirm of an upload whose object is claimed is refused
 * (`claim_due_storage_objects`).
 */
export async function claimDueStorageObjects(db: DbDriver, limit: number): Promise<string[]> {
  const data = await db.call("claim_due_storage_objects", {
    p_limit: limit,
  });
  return data;
}

/**
 * Forgets queued objects once they have been deleted from storage, in one request's body, and
 * returns how many it forgot: one another write holds stays queued for the next run.
 */
export async function forgetStorageObjects(db: DbDriver, paths: string[]): Promise<number> {
  const data = await db.call("forget_storage_objects", { p_paths: paths });
  return data;
}

/**
 * Puts off queued objects storage couldn't delete until `delaySeconds` from now, never sooner
 * than they were due, behind the due ones (`postpone_storage_objects`); returns how many: one
 * another write holds is passed over, and claimed again next.
 */
export async function postponeStorageObjects(
  db: DbDriver,
  paths: string[],
  delaySeconds: number,
): Promise<number> {
  const data = await db.call("postpone_storage_objects", {
    p_paths: paths,
    p_delay_seconds: delaySeconds,
  });
  return data;
}

/** How many queued objects are due for deletion (`count_due_storage_objects`). */
export async function countDueStorageObjects(db: DbDriver): Promise<number> {
  const data = await db.call("count_due_storage_objects", {});
  return data;
}
