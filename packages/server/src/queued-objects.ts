import { forgetStorageObjects, postponeStorageObjects } from "@copypaste/db/queries";
import type { ServerDeps } from "./server-deps.ts";

/** How long an object storage couldn't delete waits before it is tried again: past this run. */
export const FAILED_DELETE_DELAY_S = 3_600;

/**
 * Deletes queued objects (`storage_gc`) from the store, then forgets those deleted, so they stop
 * counting toward the site's file storage, and puts off those storage couldn't delete
 * (`FAILED_DELETE_DELAY_S`) for the cleanup. Only for keys no link may still write: an upload's
 * stays queued until no upload begun with its link can still arrive. Returns how many it forgot
 * (one another write holds stays queued, its object deleted again next run) and the keys storage
 * couldn't delete. A host that runs without a file store deletes and forgets none: they stay
 * queued, as they were, for a host that reaches the store again.
 */
export async function deleteQueuedObjects(
  deps: Pick<ServerDeps, "db" | "storage">,
  paths: string[],
): Promise<{ forgotten: number; failed: string[] }> {
  const store = deps.storage();
  if (store === null) return { forgotten: 0, failed: [] };
  const failed = new Set(await store.deleteObjects(paths));
  const deleted = paths.filter((path) => !failed.has(path));
  const forgotten = deleted.length > 0 ? await forgetStorageObjects(deps.db(), deleted) : 0;
  if (failed.size > 0) {
    await postponeStorageObjects(deps.db(), [...failed], FAILED_DELETE_DELAY_S);
  }
  return { forgotten, failed: [...failed] };
}
