import type { ChannelSubjectRow } from "./channel-subject.ts";
import type { ClipLinkRow } from "./clip-links.ts";
import type {
  ClipFileRow,
  ClipKeySlotRow,
  ClipRow as StoredClipRow,
  ClipUpdateRow,
} from "./database.ts";

export type { ChannelSubjectRow, ClipFileRow, ClipKeySlotRow, ClipLinkRow, ClipUpdateRow };

/** A confirmed upload, which the schema gives its expiry (`clip_files_expires_iff_uploaded`). */
export type UploadedFileRow = ClipFileRow & { uploaded: true; expires_at: string };

/**
 * A clip's row as every read gives it: without its entry private key, which only
 * `find_clip_entries` reads, to one who may open its entries.
 */
export type ClipRow = Omit<StoredClipRow, "entry_private_key">;

/**
 * A clip row with its file rows (`clip_files_of`), its key slots (`clip_key_slots_of`), its links
 * (`clip_links_of`), its updates (`clip_updates_of`) and how many entries it holds unmerged.
 */
export type ClipWithFiles = ClipRow & {
  clip_files: ClipFileRow[];
  clip_key_slots: ClipKeySlotRow[];
  clip_links: ClipLinkRow[];
  clip_updates: ClipUpdateRow[];
  pending_entries: number;
};

/**
 * A clip row without its text and its last save, with its key slots (`clip_key_slots_of`), its
 * links (`clip_links_of`) and how many entries it holds unmerged, as `clip_without_text` reads
 * it.
 */
export type ClipMetaRow = Omit<
  ClipRow,
  "content" | "crdt_state" | "crdt_snapshot" | "last_save_id"
> & {
  clip_key_slots: ClipKeySlotRow[];
  clip_links: ClipLinkRow[];
  pending_entries: number;
};

/** A clip read without its text, as `find_clip_without_text` returns it. */
export type ClipWithoutText = ClipMetaRow & {
  last_save_id: string | null;
  has_crdt_state: boolean;
  clip_files: ClipFileRow[];
};

/** What a device behind the clip's stored state catches up from (`find_clip_catch_up`). */
export type ClipCatchUpRow = Omit<ClipRow, "content" | "crdt_state" | "last_save_id"> & {
  clip_key_slots: ClipKeySlotRow[];
  clip_updates: ClipUpdateRow[];
};

/**
 * A clip as `burn_clip` returns it, without its write proof's hash. `files_deleted_after` is set
 * only once it burned, not when burn-after-read was turned off before the burn.
 */
export type BurnedClip = Omit<
  ClipWithFiles,
  "owner_token_hash" | "write_proof_hash" | "last_save_id" | "crdt_snapshot"
> & { files_deleted_after?: string };

const isUploaded = (file: ClipFileRow): file is UploadedFileRow =>
  file.uploaded && file.expires_at !== null;

/** Confirmed uploads of a clip, in the order they were registered. */
export function uploadedFiles(clip: Pick<ClipWithFiles, "clip_files">): UploadedFileRow[] {
  return clip.clip_files.filter(isUploaded).sort((a, b) => a.seq - b.seq);
}
