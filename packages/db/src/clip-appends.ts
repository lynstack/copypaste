import type { AuthorizedClip } from "./authorized-clip.ts";
import type { TakenEntries } from "./clip-entries.ts";
import type { ClipFileRow, ClipMetaRow, ClipCatchUpRow, ClipUpdateRow } from "./clip-rows.ts";
import type { DbDriver } from "./db-driver.ts";

/** The log's size after an append: its updates, and their bytes together. */
type LogSize = { updates: number; bytes: number };

/** `append_clip_update_as_authorized`'s result, each status as its SQL comment says. */
export type AppendResult =
  | {
      status: "ok";
      /** Without its text, with its file rows as of the version it moved the clip to. */
      clip: ClipMetaRow & { clip_files: ClipFileRow[] };
      missed: ClipUpdateRow[];
      log: LogSize;
    }
  | { status: "behind"; clip: ClipCatchUpRow }
  | { status: "gone" | "changed" | "encryption" | "full" | "entriesChanged" };

/** Appends `update` to the clip's text (`append_clip_update_as_authorized`). */
export async function appendClipUpdateAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  append: {
    keyId: string | null;
    after: number;
    update: string;
    maxUpdates: number;
    maxBytes: number;
    saveId: string | null;
    /** The save of this device's in flight beside it, sent over the same version. */
    beside: string | null;
    /** The entries the update merges, taken from the clip as it is stored; null: none. */
    entries: TakenEntries | null;
  },
): Promise<AppendResult> {
  const data = await db.call("append_clip_update_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: append.keyId,
    p_after: append.after,
    p_update: append.update,
    p_max_updates: append.maxUpdates,
    p_max_bytes: append.maxBytes,
    ...(append.saveId ? { p_save_id: append.saveId } : {}),
    ...(append.beside ? { p_beside: append.beside } : {}),
    ...(append.entries
      ? { p_entries_through: append.entries.through, p_entries_count: append.entries.count }
      : {}),
  });
  return data as AppendResult;
}
