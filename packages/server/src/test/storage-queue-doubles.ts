import type { DbDriver } from "@copypaste/db/driver";
import { world } from "./clip-route-state.ts";

/** Whether another write holds the queued object's row: from before its claim, or after. */
const held = (path: string) => world.heldObjects.has(path) || world.heldAtForget.has(path);

/** The cleanup's queue of objects to delete, in `world.queuedObjects`, as its SQL functions do. */
export const storageQueueDoubles = {
  // Like `claim_due_storage_objects`: the queued objects due by now, oldest first, passing over
  // one another write holds (`heldObjects`), each marked claimed.
  claimDueStorageObjects: async (_db: DbDriver, limit: number) => {
    world.claims.push(limit);
    const now = Date.now();
    const claimed = [...world.queuedObjects]
      .filter(([path, due]) => due.getTime() <= now && !world.heldObjects.has(path))
      .sort(([, a], [, b]) => a.getTime() - b.getTime())
      .slice(0, limit)
      .map(([path]) => path);
    for (const path of claimed) world.claimedObjects.add(path);
    return claimed;
  },
  databaseSizeBytes: async (_db: DbDriver) => world.databaseBytes,
  fileStorageBytes: async (_db: DbDriver) => {
    world.fileStorageAsked++;
    return world.fileStorageBytes;
  },
  // Like `forget_storage_objects`: passes over a row another write holds (`heldObjects`, or
  // `heldAtForget`, taken after the claim).
  forgetStorageObjects: async (_db: DbDriver, paths: string[]) => {
    const forgotten = paths.filter((path) => !held(path));
    for (const path of forgotten) {
      world.queuedObjects.delete(path);
      world.claimedObjects.delete(path);
    }
    return forgotten.length;
  },

  // Mirrors `postpone_storage_objects`: puts off each path no other write holds, never sooner.
  postponeStorageObjects: async (_db: DbDriver, paths: string[], delaySeconds: number) => {
    const postponed = paths.filter((path) => world.queuedObjects.has(path) && !held(path));
    const until = Date.now() + delaySeconds * 1000;
    for (const path of postponed) {
      const due = world.queuedObjects.get(path)?.getTime() ?? until;
      world.queuedObjects.set(path, new Date(Math.max(due, until)));
    }
    return postponed.length;
  },
  // Mirrors `count_due_storage_objects`.
  countDueStorageObjects: async (_db: DbDriver) =>
    [...world.queuedObjects.values()].filter((due) => due.getTime() <= Date.now()).length,
};
