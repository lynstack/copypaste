import { DATABASE_SIZE_WARN_SHARE, FILE_STORAGE_WARN_SHARE } from "@copypaste/core/limits";
import {
  reclaimExpired,
  countDueStorageObjects,
  databaseSizeBytes,
  fileStorageBytes,
  claimDueStorageObjects,
} from "@copypaste/db/queries";
import { sameSecret } from "@copypaste/protocol/secret";
import { handle, HttpError, json } from "./http.ts";
import { deleteQueuedObjects } from "./queued-objects.ts";
import type { ServerDeps } from "./server-deps.ts";

/** Stop starting new batches after this long, to finish well inside the function timeout. */
export const TIME_BUDGET_MS = 45_000;
/** How many storage objects one batch deletes. */
export const OBJECT_BATCH = 1_000;

/**
 * Daily cron: reruns the pg_cron clip cleanup in case pg_cron is off, then, on a host that runs a
 * file store, deletes queued file objects from storage until the queue is empty or time runs low,
 * putting off any storage couldn't delete (`FAILED_DELETE_DELAY_S`), and logs what it did, the
 * objects still due, the database's size and the files', warning as one nears its limit, if it
 * has one (`databaseSizeLimitBytes`, `fileStorageLimitBytes`).
 * Requires `cronSecret` as the bearer token.
 */
export const runCleanup = handle(async (deps: ServerDeps, req: Request) => {
  authorize(deps, req);
  const started = Date.now();

  const expiredClips = await reclaimExpired(deps.db());

  let forgottenObjects = 0;
  let failedObjects = 0;
  const hasFileStore = deps.storage() !== null;
  while (hasFileStore && Date.now() - started < TIME_BUDGET_MS) {
    const paths = await claimDueStorageObjects(deps.db(), OBJECT_BATCH);
    if (paths.length === 0) break;
    const { forgotten, failed } = await deleteQueuedObjects(deps, paths);
    forgottenObjects += forgotten;
    failedObjects += failed.length;
    if (paths.length < OBJECT_BATCH) break;
  }

  const pendingObjects = await countDueStorageObjects(deps.db());
  const databaseBytes = await databaseSizeBytes(deps.db());
  const storedBytes = hasFileStore ? await fileStorageBytes(deps.db()) : 0;
  const durationMs = Date.now() - started;
  const result = {
    expiredClips,
    forgottenObjects,
    failedObjects,
    pendingObjects,
    durationMs,
    databaseBytes,
    fileStorageBytes: storedBytes,
  };
  deps.log("cleanup", result);
  const limitBytes = deps.databaseSizeLimitBytes();
  if (limitBytes !== null && databaseBytes >= limitBytes * DATABASE_SIZE_WARN_SHARE) {
    deps.log("database_near_limit", { databaseBytes, limitBytes });
  }
  const fileLimitBytes = deps.fileStorageLimitBytes();
  if (fileLimitBytes !== null && storedBytes >= fileLimitBytes * FILE_STORAGE_WARN_SHARE) {
    deps.log("file_storage_near_limit", {
      fileStorageBytes: storedBytes,
      limitBytes: fileLimitBytes,
    });
  }
  return json(result);
});

function authorize(deps: ServerDeps, req: Request) {
  const secret = deps.cronSecret();
  const header = req.headers.get("authorization") ?? "";
  const ok = !!secret && sameSecret(header, `Bearer ${secret}`);
  if (!ok) throw new HttpError(401, "Unauthorized");
}
