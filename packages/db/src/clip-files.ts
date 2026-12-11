import { uploadPathOf } from "@copypaste/core/files";
import { COPY_LANDS_WITHIN_SECONDS, UPLOAD_LANDS_WITHIN_SECONDS } from "@copypaste/core/limits";
import * as v from "valibot";
import type { UploadBudget } from "./address-budget.ts";
import { AuthorizedResult, type AuthorizedClip } from "./authorized-clip.ts";
import { ChannelSubjectRow } from "./channel-subject.ts";
import type { UploadedFileRow } from "./clip-rows.ts";
import type { DbDriver } from "./db-driver.ts";
import { refusable, type Refused } from "./refusable.ts";

const RemoveFileResult = v.variant("status", [
  v.object({ status: v.literal("ok"), version: v.number(), announce_on: ChannelSubjectRow }),
  v.object({ status: v.literal("gone") }),
  v.object({ status: v.literal("changed") }),
]);
/**
 * `remove_clip_file_as_authorized`'s result: "ok" with the clip's version after it and the
 * channels its devices are on (`announce_on`).
 */
type RemoveFileResult = v.InferOutput<typeof RemoveFileResult>;

/** `register_clip_file_as_authorized`'s result, each outcome as its SQL comment says. */
const RegisterFileResult = v.picklist([
  ...AuthorizedResult.options,
  "full",
  "storageFull",
  "encryption",
  "replayed",
]);
export type RegisterFileResult = v.InferOutput<typeof RegisterFileResult>;

/**
 * Registers an upload (`register_clip_file_as_authorized`), its link's object at
 * `uploadPathOf(storagePath)`, queued `UPLOAD_LANDS_WITHIN_SECONDS` past `confirmBy`, and spends
 * its size and its rows from `budget`: past either, the function's refusal
 * ("addressBudgetSpent") as `Refused`.
 */
export async function registerClipFileAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  file: {
    fileId: string;
    storagePath: string;
    name: string;
    mime: string;
    size: number;
    maxFiles: number;
    /**
     * The most the site's file storage may hold as `file_storage_bytes` counts it, in bytes; null:
     * whatever it holds.
     */
    maxStoredBytes: number | null;
    /** How long its upload link lasts: a retry of the request gets it until then. */
    linkWindowSeconds: number;
    confirmBy: Date;
    keyId: string | null;
    /** The file's key wrapped under the clip's for an encrypted clip; null for any other. */
    wrappedKey: string | null;
    /** Kept with the file's id, so a retry of the request gets that id. */
    idempotencyKey: string | null;
  },
  budget: UploadBudget,
): Promise<RegisterFileResult | Refused> {
  const answer = await refusable(
    db.call("register_clip_file_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: clip.burn_after_read,
      p_file_id: file.fileId,
      p_storage_path: file.storagePath,
      p_upload_path: uploadPathOf(file.storagePath),
      p_name: file.name,
      p_mime: file.mime,
      p_size: file.size,
      p_max_files: file.maxFiles,
      p_link_window: `${file.linkWindowSeconds} seconds`,
      p_confirm_by: file.confirmBy.toISOString(),
      p_upload_window: `${UPLOAD_LANDS_WITHIN_SECONDS} seconds`,
      p_key_id: file.keyId,
      p_wrapped_key: file.wrappedKey,
      ...(file.maxStoredBytes === null ? {} : { p_max_stored_bytes: file.maxStoredBytes }),
      ...(file.idempotencyKey ? { p_idempotency_key: file.idempotencyKey } : {}),
      ...(budget
        ? {
            p_address: budget.address,
            p_address_bytes: budget.dailyFileBytes,
            p_address_row_bytes: budget.dailyClipBytes,
          }
        : {}),
    }),
  );
  if (answer.status === "refused") return answer;
  return v.parse(RegisterFileResult, answer.data);
}

/** Removes one of the clip's files (`remove_clip_file_as_authorized`). */
export async function removeClipFileAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  fileId: string,
): Promise<RemoveFileResult> {
  const data = await db.call("remove_clip_file_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_file_id: fileId,
  });
  return v.parse(RemoveFileResult, data);
}

const BeginCopyResult = v.picklist([...AuthorizedResult.options, "confirmed", "expired"]);
/** `begin_clip_file_copy_as_authorized`'s result. */
export type BeginCopyResult = v.InferOutput<typeof BeginCopyResult>;

/**
 * Queues `copyPath` (`copyPathOf`) before a confirmation copies an upload there
 * (`begin_clip_file_copy_as_authorized`, its window `COPY_LANDS_WITHIN_SECONDS`).
 */
export async function beginClipFileCopyAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  file: { id: string; copyPath: string },
): Promise<BeginCopyResult> {
  const data = await db.call("begin_clip_file_copy_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_file_id: file.id,
    p_copy_path: file.copyPath,
    p_copy_window: `${COPY_LANDS_WITHIN_SECONDS} seconds`,
  });
  return v.parse(BeginCopyResult, data);
}

const RemovePendingFileResult = v.picklist([...AuthorizedResult.options, "confirmed"]);
/** `remove_pending_clip_file_as_authorized`'s result. */
export type RemovePendingFileResult = v.InferOutput<typeof RemovePendingFileResult>;

/** Removes a file of the clip only while pending (`remove_pending_clip_file_as_authorized`). */
export async function removePendingClipFileAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  fileId: string,
): Promise<RemovePendingFileResult> {
  const data = await db.call("remove_pending_clip_file_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_file_id: fileId,
  });
  return v.parse(RemovePendingFileResult, data);
}

type ConfirmFileResult =
  | { status: "ok"; file: UploadedFileRow; version: number; announce_on: ChannelSubjectRow }
  | { status: "gone" }
  | { status: "changed" }
  | { status: "expired" };

/**
 * Marks one of the clip's uploads as stored at `storagePath`, the copy this confirmation made
 * (`confirm_clip_file_as_authorized`). One stored already is returned as it is: the caller's
 * copy, if it made one, is then its own to delete.
 */
export async function confirmClipFileAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  file: { id: string; storagePath: string; size: number; fileDays: number },
): Promise<ConfirmFileResult> {
  const data = await db.call("confirm_clip_file_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_file_id: file.id,
    p_storage_path: file.storagePath,
    p_size: file.size,
    p_file_days: file.fileDays,
  });
  return data as ConfirmFileResult;
}
