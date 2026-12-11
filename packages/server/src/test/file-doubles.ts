import { isLiveFile, uploadPathOf } from "@copypaste/core/files";
import { CLIP_ROW_BYTES, COPY_LANDS_WITHIN_SECONDS } from "@copypaste/core/limits";
import type { DbDriver } from "@copypaste/db/driver";
import type * as DbModule from "@copypaste/db/queries";
import type {
  BeginCopyResult,
  Refused,
  RegisterFileResult,
  RemovePendingFileResult,
} from "@copypaste/db/queries";
import { channelSubjectOf } from "./clip-read-shapes.ts";
import {
  locked,
  lockedUnderKey,
  moveOn,
  runBeforeWrite,
  spend,
  storedBytes,
  uploadObjectDue,
  world,
} from "./clip-route-state.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The doubles of a clip's file writes, reading and recording `world` as `dbDoubles` do. */
export const fileDoubles = {
  // Like `register_clip_file_as_authorized`, in its order: gone or changed (`locked`), "replayed"
  // while the file its key's registration names still waits within its link's window, the key id
  // check (the SQL tests'; `registerResults` stands for it), "full" once the clip holds `maxFiles`
  // live files, "storageFull" once its file rows and this one hold more than `maxStoredBytes`. That
  // is `file_storage_bytes` but for the queued objects no row of the world's one clip names (a
  // removed file's, a copy's, an upload's beside its confirmed file), which the SQL tests count.
  // Then its size and its rows are spent from the address's budgets (`spend`), refused past either
  // with nothing spent. "ok" adds the pending row, queues its upload's object (`uploadPathOf`,
  // `uploadObjectDue`), and keeps the key with the file's id in place of any record of the key
  // before.
  registerClipFileAsAuthorized: async (
    ...[, clip, file, budget]: Parameters<typeof DbModule.registerClipFileAsAuthorized>
  ): Promise<RegisterFileResult | Refused> => {
    runBeforeWrite();
    const { keyId, idempotencyKey: key } = file;
    world.authorized.push({ write: "registerFile", burn: clip.burn_after_read, key, keyId });
    const row = locked(clip);
    if (typeof row === "string") return row;
    const first = key === null ? undefined : world.applied.get(key);
    const answer = first?.kind === "register_file" ? first.answer : null;
    const firstFileId = (answer as { file_id?: string } | null)?.file_id;
    const windowStart = Date.now() - file.linkWindowSeconds * 1000;
    const waitedOn = row.clip_files.some(
      (f) => f.id === firstFileId && !f.uploaded && Date.parse(f.created_at) > windowStart,
    );
    if (waitedOn) return "replayed";
    const result = world.registerResults.shift() ?? "ok";
    if (result !== "ok") return result;
    if (row.clip_files.filter((f) => isLiveFile(f)).length >= file.maxFiles) return "full";
    // Expired or past its deadline, a row's object is still stored until the cleanup deletes it.
    const held = row.clip_files.reduce((bytes, f) => bytes + Number(f.size), 0);
    if (file.maxStoredBytes !== null && held + file.size > file.maxStoredBytes)
      return "storageFull";
    const files = budget && { address: budget.address, dailyBytes: budget.dailyFileBytes };
    const rows = budget && { address: budget.address, dailyBytes: budget.dailyClipBytes };
    const rowBytes = CLIP_ROW_BYTES + storedBytes(file.name) + storedBytes(file.mime);
    const spentBefore = new Map(world.spent);
    const refusal = spend(files, "files", file.size) ?? spend(rows, "clips", rowBytes);
    if (refusal) {
      world.spent = spentBefore;
      return refusal;
    }
    const { fileId: id, storagePath: storage_path, name, mime, size } = file;
    const pending = {
      id,
      clip_id: clip.id,
      storage_path,
      name,
      mime,
      size,
      uploaded: false,
      key_id: row.key_id,
      wrapped_key: file.wrappedKey,
    };
    const created_at = new Date().toISOString();
    const confirm_by = file.confirmBy.toISOString();
    // After every file of the clip's, as the table's identity numbers them across clips.
    const seq = Math.max(0, ...row.clip_files.map((f) => f.seq)) + 1;
    const registered = { ...pending, seq, created_at, confirm_by, expires_at: null };
    world.current = { ...row, clip_files: [...row.clip_files, registered] };
    world.queuedObjects.set(uploadPathOf(storage_path), uploadObjectDue(registered));
    if (key !== null) {
      world.applied.set(key, {
        clipId: clip.id,
        kind: "register_file",
        version: null,
        answer: { file_id: id },
      });
    }
    return "ok";
  },
  // Like `begin_clip_file_copy_as_authorized`, under the key it was authorized under
  // (`lockedUnderKey`): "confirmed" for a file stored already, "expired" past its deadline; "ok"
  // queues the copy's key until then, or `COPY_LANDS_WITHIN_SECONDS` from now if later. Whether
  // the key is a copy of the file (`is_copy_path_of`) is the SQL tests': the route makes it with
  // `copyPathOf`.
  beginClipFileCopyAsAuthorized: async (
    ...[, clip, { id: fileId, copyPath }]: Parameters<typeof DbModule.beginClipFileCopyAsAuthorized>
  ): Promise<BeginCopyResult> => {
    runBeforeWrite();
    world.authorized.push({ write: "beginFileCopy", burn: clip.burn_after_read });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return row;
    const file = row.clip_files.find((f) => f.id === fileId);
    if (!file) return "gone";
    if (file.uploaded) return "confirmed";
    if (!isLiveFile(file)) return "expired";
    const landed = Date.now() + COPY_LANDS_WITHIN_SECONDS * 1000;
    world.queuedObjects.set(copyPath, new Date(Math.max(Date.parse(file.confirm_by), landed)));
    return "ok";
  },
  // Like `confirm_clip_file_as_authorized`, under the key it was authorized under
  // (`lockedUnderKey`): one confirmed already is returned as it is, at the key it was confirmed
  // at; one whose copy's tombstone a cleanup claimed or forgot is refused as expired; a confirmed
  // one's is lifted, its key recorded, and it expires `fileDays` from now; "ok" names the clip's
  // channels (`announce_on`). With
  // `confirmAnswerLost`, the confirmation commits and then throws, once.
  confirmClipFileAsAuthorized: async (
    ...[, clip, file]: Parameters<typeof DbModule.confirmClipFileAsAuthorized>
  ) => {
    const { id: fileId, storagePath, size, fileDays } = file;
    runBeforeWrite();
    world.authorized.push({ write: "confirmFile", burn: clip.burn_after_read });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return { status: row };
    const held = row.clip_files.find((f) => f.id === fileId);
    if (!held) return { status: "gone" as const };
    if (held.uploaded && held.expires_at !== null) {
      return {
        status: "ok" as const,
        file: { ...held, uploaded: true as const, expires_at: held.expires_at },
        version: row.version,
        announce_on: channelSubjectOf(row),
      };
    }
    if (!isLiveFile(held)) return { status: "expired" as const };
    const tombstoned = world.queuedObjects.has(storagePath);
    if (!tombstoned || world.claimedObjects.has(storagePath)) {
      return { status: "expired" as const };
    }
    world.queuedObjects.delete(storagePath);
    const expires_at = new Date(Date.now() + fileDays * DAY_MS).toISOString();
    const stored = { storage_path: storagePath, uploaded: true as const, size, expires_at };
    const confirmed = { ...held, ...stored };
    const files = row.clip_files.map((f) => (f.id === fileId ? confirmed : f));
    const { version } = moveOn(row, { clip_files: files });
    if (world.confirmAnswerLost) {
      world.confirmAnswerLost = false;
      throw new Error("The database's answer was lost");
    }
    return { status: "ok" as const, file: confirmed, version, announce_on: channelSubjectOf(row) };
  },
  // Like `remove_clip_file_as_authorized`, under the key it was authorized under
  // (`lockedUnderKey`): a pending file's removal leaves the version as it is; an uploaded one's
  // object is queued for now, unless due later, as `queue_removed_file_object` queues it; "ok"
  // names the clip's channels (`announce_on`).
  removeClipFileAsAuthorized: async (
    _db: DbDriver,
    clip: { id: string; burn_after_read: boolean; key_id: string | null },
    fileId: string,
  ) => {
    runBeforeWrite();
    world.authorized.push({ write: "removeFile", burn: clip.burn_after_read });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return { status: row };
    const file = row.clip_files.find((f) => f.id === fileId);
    if (!file) return { status: "gone" as const };
    const files = row.clip_files.filter((f) => f.id !== fileId);
    world.current = { ...row, clip_files: files };
    if (file.uploaded) {
      const due = world.queuedObjects.get(file.storage_path);
      const now = new Date();
      world.queuedObjects.set(file.storage_path, due && due > now ? due : now);
    }
    const { version } = file.uploaded ? moveOn(world.current) : world.current;
    return { status: "ok" as const, version, announce_on: channelSubjectOf(row) };
  },
  // Like `remove_pending_clip_file_as_authorized`, under the key it was authorized under
  // (`lockedUnderKey`): "confirmed" keeps a file stored meanwhile; "ok" drops the pending row,
  // its upload's and copies' tombstones left as queued.
  removePendingClipFileAsAuthorized: async (
    _db: DbDriver,
    clip: { id: string; burn_after_read: boolean; key_id: string | null },
    fileId: string,
  ): Promise<RemovePendingFileResult> => {
    runBeforeWrite();
    world.authorized.push({ write: "removePendingFile", burn: clip.burn_after_read });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return row;
    const file = row.clip_files.find((f) => f.id === fileId);
    if (!file) return "gone";
    if (file.uploaded) return "confirmed";
    world.current = { ...row, clip_files: row.clip_files.filter((f) => f.id !== fileId) };
    return "ok";
  },
};
