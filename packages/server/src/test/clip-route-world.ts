import { channelLinks } from "@copypaste/core/access";
import { isExpired } from "@copypaste/core/expiry";
import type { DbDriver } from "@copypaste/db/driver";
import type { AppliedRequest, ReadBudget, RevealResult, RenewedBy } from "@copypaste/db/queries";
import { refused } from "../http.ts";
import type { ChannelSubject } from "../live-sync/channel-topics.ts";
import type { ServerDeps } from "../server-deps.ts";
import {
  catchUpOf,
  channelSubjectOf,
  foundClip,
  withLoadedFiles,
  withoutText,
} from "./clip-read-shapes.ts";
import { deleteClip, lockedUnderKey, runBeforeWrite, world } from "./clip-route-state.ts";
import { entryDoubles } from "./entry-doubles.ts";
import { fileDoubles } from "./file-doubles.ts";
import { keyDoubles } from "./key-doubles.ts";
import { linkDoubles } from "./link-doubles.ts";
import { saveDoubles } from "./save-doubles.ts";
import { storageQueueDoubles } from "./storage-queue-doubles.ts";

// The doubles below read and record `world` (./clip-route-state.ts), so a clip route's own rules
// are under test; tests take the world from here, beside the doubles.
export {
  queueAsRegistered,
  resetWorld,
  spentKey,
  uploadObjectDue,
  world,
  writeConcurrently,
} from "./clip-route-state.ts";

/** The clip under the name as the reads find it: an expired one is gone (`find_and_renew_clip`). */
const liveClip = () =>
  world.current && !isExpired(world.current.expires_at) ? withLoadedFiles(world.current) : null;

export const activeClipDoubles = {
  findAndRenewActiveClip: async (
    _deps: ServerDeps,
    _req: Request,
    _slug: string,
    renewedBy: RenewedBy,
  ) => {
    world.wholeReads++;
    world.renewedFor.push(renewedBy.proofHashes);
    return liveClip();
  },
  findActiveClipWithoutText: async () => {
    const live = liveClip();
    return live && withoutText(live);
  },
  // Like `find_and_renew_clip`: only the row while the clip is as the request holds it.
  findAndRenewActiveClipOrHeldRow: async (
    _deps: ServerDeps,
    _req: Request,
    _slug: string,
    held: { createdAt: string; version: number },
    renewedBy: RenewedBy,
  ) => {
    world.heldLookups++;
    world.renewedFor.push(renewedBy.proofHashes);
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
  ...saveDoubles,
  // Like `burn_on_reveal`: returns the clip as it was, but what its reader isn't shown (its write
  // proof's hash), deleting it
  // only while burn-after-read is on, refusing as "notFound" one expired under its lock, and as
  // "encryption" a clip under another key than the one the reader checked (`expectKeyId`).
  burnOnReveal: async (
    _db: DbDriver,
    clipId: string,
    expectKeyId: string | null,
    deleteAfter: Date,
    key: string | null,
  ): Promise<RevealResult> => {
    runBeforeWrite();
    world.burns.push({ clipId, expectKeyId, deleteAfter, key });
    const found = world.current;
    if (found?.id !== clipId) return { status: "gone" };
    if (isExpired(found.expires_at)) {
      return { status: "refused", reason: "The clip expired", code: "notFound" };
    }
    const {
      owner_token_hash: _token,
      last_save_id: _saveId,
      crdt_snapshot: _snapshot,
      write_proof_hash: _proofHash,
      ...rest
    } = withLoadedFiles(found);
    const burned = rest;
    if (!found.burn_after_read) return { status: "ok", clip: burned };
    if (found.key_id !== expectKeyId) {
      return { status: "refused", reason: "key changed", code: "encryption" };
    }
    deleteClip(found, deleteAfter);
    return {
      status: "ok",
      clip: { ...burned, files_deleted_after: deleteAfter.toISOString() },
    };
  },
  // Like `delete_clip_as_authorized`: only under the key it was authorized under
  // (`lockedUnderKey`), returning the clip as deleted (`announce_on`).
  deleteClipAsAuthorized: async (
    _db: DbDriver,
    clip: { id: string; burn_after_read: boolean; key_id: string | null },
    key: string | null,
  ) => {
    runBeforeWrite();
    world.authorized.push({ write: "delete", burn: clip.burn_after_read, key });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return { status: row };
    // As `delete_clip` does, through `queue_removed_file_object`.
    deleteClip(row);
    return { status: "ok" as const, announce_on: channelSubjectOf(row) };
  },
  ...fileDoubles,
  ...keyDoubles,
  ...linkDoubles,
  ...entryDoubles,
  findAndCountAppliedRequest: async (_db: DbDriver, key: string): Promise<AppliedRequest | null> => {
    if (!world.databaseReachable) throw new Error("connect ECONNREFUSED");
    return world.appliedLookups.length > 0
      ? (world.appliedLookups.shift() ?? null)
      : (world.applied.get(key) ?? null);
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
  // Like `find_and_renew_clip`: the clip, expired or not, and whether it is still as `held`. No
  // double spends a day of reads: what that refuses is tested on the test site.
  findAndRenewClip: async (
    _db: DbDriver,
    _slug: string,
    _renewedBy: RenewedBy,
    _reads: ReadBudget,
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
};

export const announceDoubles = {
  announce: (_deps: ServerDeps, slug: string, clip: ChannelSubject["clip"], message: unknown) => {
    // Its read links name its channels too (`clipTopics`): named when it holds any.
    const readLinks = channelLinks(clip?.clip_links ?? []).map((l) => l.link_id);
    const subject = clip && {
      id: clip.id,
      burn: clip.burn_after_read,
      encrypted: clip.encrypted,
      ...(readLinks.length > 0 ? { readLinks } : {}),
    };
    world.announcedTo.push({ slug, clip: subject });
    world.announced.push(message);
  },
};
