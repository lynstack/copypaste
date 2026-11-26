import { isExpired } from "@copypaste/core/expiry";
import type { DbDriver } from "@copypaste/db/driver";
import type * as DbModule from "@copypaste/db/queries";
import type { AppendResult, AppliedRequest, BurnResult } from "@copypaste/db/queries";
import { clipRow } from "./clip-fixtures.ts";
import { refused } from "../http.ts";
import type { ServerDeps } from "../server-deps.ts";
import { catchUpOf, foundClip, metaOf, withLoadedFiles, withoutText } from "./clip-read-shapes.ts";
import {
  deleteClip,
  keepWhileUsed,
  locked,
  moveOn,
  runBeforeWrite,
  world,
  type ClipChanged,
} from "./clip-route-state.ts";
import { fileDoubles } from "./file-doubles.ts";
import { storageQueueDoubles } from "./storage-queue-doubles.ts";

// The doubles below read and record `world` (./clip-route-state.ts), so a clip route's own rules
// are under test; tests take the world from here, beside the doubles.
export {
  queueAsRegistered,
  resetWorld,
  uploadObjectDue,
  world,
  writeConcurrently,
} from "./clip-route-state.ts";

/** The clip under the name as the reads find it: an expired one is gone (`find_and_renew_clip`). */
const liveClip = () =>
  world.current && !isExpired(world.current.expires_at) ? withLoadedFiles(world.current) : null;

export const activeClipDoubles = {
  findAndRenewActiveClip: async () => {
    world.wholeReads++;
    return liveClip();
  },
  findActiveClipWithoutText: async () => {
    const live = liveClip();
    return live && withoutText(live);
  },
  // Like `find_and_renew_clip`: only the row while the clip is as the request holds it.
  findAndRenewActiveClipOrHeldRow: async (
    _deps: ServerDeps,
    _slug: string,
    held: { createdAt: string; version: number },
  ) => {
    world.heldLookups++;
    const current = liveClip();
    if (!current) return null;
    const found = foundClip(current, held);
    world.afterHeldLookup?.();
    return found;
  },
  requireActiveClipWithoutText: async () => {
    const live = liveClip();
    if (!live) throw refused("notFound");
    return withoutText(live);
  },
};

export const ownerTokenDoubles = {
  // Ownership is a row's: a clip made again under the name has another creator.
  isOwner: (clip: { owner_token_hash: string }) => world.owner && clip.owner_token_hash === "hash",
};

export const dbDoubles = {
  appendClipUpdateAsAuthorized: async (
    _db: DbDriver,
    clip: { id: string; burn_after_read: boolean },
    append: object,
  ): Promise<AppendResult> => {
    runBeforeWrite();
    world.appends.push({ clip, append });
    const row = locked(clip);
    if (typeof row === "string") return { status: row };
    const scripted = world.appendResults.shift();
    if (scripted) return scripted;
    // Like `append_clip_update_as_authorized`: the clip without its text, with its files.
    const moved = moveOn(row);
    const answered = { ...metaOf(moved), clip_files: withLoadedFiles(moved).clip_files };
    return { status: "ok", clip: answered, missed: [], log: { updates: 1, bytes: 4 } };
  },
  // Like `burn_clip`: answers the clip as it was, but what its reader isn't shown, deleting it
  // only while burn-after-read is on, refusing as "notFound" one expired under its lock, and as
  // "encryption" a clip under another key than the one the reader checked (`expectSalt`).
  burnClip: async (
    _db: DbDriver,
    clipId: string,
    expectSalt: string | null,
    deleteAfter: Date,
    key: string | null,
  ): Promise<BurnResult> => {
    runBeforeWrite();
    world.burns.push({ clipId, expectSalt, deleteAfter, key });
    const found = world.current;
    if (found?.id !== clipId) return { status: "gone" };
    if (isExpired(found.expires_at)) {
      return { status: "refused", reason: "The clip expired", code: "notFound" };
    }
    const {
      owner_token_hash: _token,
      last_save_id: _saveId,
      crdt_snapshot: _snapshot,
      ...burned
    } = withLoadedFiles(found);
    if (!found.burn_after_read) return { status: "ok", clip: burned };
    if (found.salt !== expectSalt) {
      return { status: "refused", reason: "key changed", code: "encryption" };
    }
    deleteClip(found, deleteAfter);
    return {
      status: "ok",
      clip: { ...burned, files_deleted_after: deleteAfter.toISOString() },
    };
  },
  deleteClipAsAuthorized: async (
    _db: DbDriver,
    clip: { id: string; burn_after_read: boolean },
    key: string | null,
  ) => {
    runBeforeWrite();
    world.authorized.push({ write: "delete", burn: clip.burn_after_read, key });
    const row = locked(clip);
    if (typeof row === "string") return row;
    // As `delete_clip` does, through `queue_removed_file_object`.
    deleteClip(row);
    return "ok" as const;
  },
  ...fileDoubles,
  findAppliedRequest: async (_db: DbDriver, key: string): Promise<AppliedRequest | null> => {
    if (!world.databaseReachable) throw new Error("connect ECONNREFUSED");
    return world.appliedLookups.length > 0
      ? (world.appliedLookups.shift() ?? null)
      : (world.applied.get(key) ?? null);
  },
  // Like `create_clip`: refused while the name holds a clip (its unique slug), and otherwise the
  // row as the table's defaults complete it, answered alone, without the file and update rows a
  // clip read joins, its key kept with it.
  createClip: async (...[, values, key]: Parameters<typeof DbModule.createClip>) => {
    runBeforeWrite();
    world.inserts.push(values);
    if (world.current) return null;
    const now = new Date().toISOString();
    const sent = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
    world.current = keepWhileUsed({
      ...clipRow(),
      ...INSERT_DEFAULTS,
      ...sent,
      version: 1,
      created_at: now,
      updated_at: now,
      clip_files: [],
      clip_updates: [],
    });
    if (key !== null)
      world.applied.set(key, { clipId: world.current.id, version: 1, answer: null });
    const { clip_files: _files, clip_updates: _updates, ...row } = world.current;
    return row;
  },
  // Like `reclaim_expired` for the one clip: deletes it once expired, queuing its files'
  // objects. Its stale pending uploads and expired request records are the SQL tests'.
  reclaimExpired: async (_db: DbDriver) => {
    runBeforeWrite();
    const { current } = world;
    if (!current || !isExpired(current.expires_at)) return 0;
    deleteClip(current);
    return 1;
  },
  findAndRenewWholeClip: async (_db: DbDriver) => {
    world.wholeReads++;
    return world.current && withLoadedFiles(world.current);
  },
  findClipWithoutText: async (_db: DbDriver) => world.current && withoutText(world.current),
  findClipCatchUp: async (_db: DbDriver, clipId: string) => {
    world.beforeCatchUp?.();
    return world.current?.id === clipId ? catchUpOf(world.current) : null;
  },
  // Like `find_and_renew_clip`: the clip, expired or not, and whether it is still as `held`.
  findAndRenewClip: async (
    _db: DbDriver,
    _slug: string,
    held?: { createdAt: string; version: number },
  ) => {
    const { current } = world;
    return current && foundClip(current, held);
  },
  // Like `delete_expired_clip`: deletes the clip only while it is expired under its lock.
  deleteExpiredClip: async (_db: DbDriver, clipId: string) => {
    runBeforeWrite();
    world.expiredDeletes.push(clipId);
    const { current } = world;
    if (current?.id !== clipId || !isExpired(current.expires_at)) return false;
    deleteClip(current);
    return true;
  },
  ...storageQueueDoubles,

  // Like `update_clip_at_version`: lands only on the clip it read, at the version it read, still
  // live (`lock_live_clip`), its key kept with the version it moved the clip to.
  updateClipAtVersion: async (
    _db: DbDriver,
    clip: { id: string; version: number },
    change: object,
    key: string | null,
  ) => {
    runBeforeWrite();
    world.updates.push({ ...change, version: clip.version + 1 });
    world.updateFilters.push({ id: clip.id, version: clip.version });
    const { current } = world;
    if (
      current?.id !== clip.id ||
      current.version !== clip.version ||
      isExpired(current.expires_at)
    ) {
      return { status: "notAtVersion" as const };
    }
    // The database's triggers refuse only a row the update still matches.
    const refusal = world.updateRefusal;
    world.updateRefusal = null;
    if (refusal) return { status: "refused" as const, ...refusal };
    const moved = moveOn(current, change);
    if (key !== null)
      world.applied.set(key, { clipId: clip.id, version: moved.version, answer: null });
    return { status: "ok" as const, clip: metaOf(moved) };
  },
};

/** What the `clips` table fills in on an insert that leaves a column out. */
const INSERT_DEFAULTS = {
  content: "",
  crdt_state: null,
  crdt_snapshot: null,
  last_save_id: null,
  encrypted: false,
  salt: null,
  burn_after_read: false,
  expires_at: null,
  kept_while_used: false,
  snapshot_version: 0,
  burn_version: 0,
  expiry_version: 0,
} satisfies Partial<ClipChanged>;

export const announceDoubles = {
  announce: (
    _deps: ServerDeps,
    slug: string,
    clip: { id: string; burn_after_read: boolean } | null,
    message: unknown,
  ) => {
    world.announcedTo.push({ slug, clip: clip && { id: clip.id, burn: clip.burn_after_read } });
    world.announced.push(message);
  },
};
