import type { ClipFileRow, ClipRow, ClipUpdateRow } from "./database.ts";

export type { ClipFileRow, ClipRow, ClipUpdateRow };

/** A confirmed upload, which the schema gives its expiry (`clip_files_expires_iff_uploaded`). */
export type UploadedFileRow = ClipFileRow & { uploaded: true; expires_at: string };

/** A clip row with its file rows (`clip_files_of`) and its updates (`clip_updates_of`). */
export type ClipWithFiles = ClipRow & { clip_files: ClipFileRow[]; clip_updates: ClipUpdateRow[] };

/** A clip row without its text and its last save, as `clip_without_text` reads it. */
export type ClipMetaRow = Omit<
  ClipRow,
  "content" | "crdt_state" | "crdt_snapshot" | "last_save_id"
>;

/** A clip read without its text, as `find_clip_without_text` answers it. */
export type ClipWithoutText = ClipMetaRow & {
  last_save_id: string | null;
  has_crdt_state: boolean;
  clip_files: ClipFileRow[];
};

/** What a device behind the clip's stored state catches up from (`find_clip_catch_up`). */
export type ClipCatchUpRow = Omit<ClipRow, "content" | "crdt_state" | "last_save_id"> & {
  clip_updates: ClipUpdateRow[];
};

/**
 * A clip as `burn_clip` answers it. `files_deleted_after` is set only once it burned, not when
 * burn-after-read was turned off before the burn.
 */
export type BurnedClip = Omit<
  ClipWithFiles,
  "owner_token_hash" | "last_save_id" | "crdt_snapshot"
> & { files_deleted_after?: string };

const isUploaded = (file: ClipFileRow): file is UploadedFileRow =>
  file.uploaded && file.expires_at !== null;

/** Confirmed uploads of a clip, oldest first. */
export function uploadedFiles(clip: Pick<ClipWithFiles, "clip_files">): UploadedFileRow[] {
  return clip.clip_files
    .filter(isUploaded)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}
