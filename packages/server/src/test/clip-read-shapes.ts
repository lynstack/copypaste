import { isLiveFile } from "@copypaste/core/files";
import type {
  ChannelSubjectRow,
  ClipCatchUpRow,
  ClipMetaRow,
  ClipWithFiles,
  ClipWithoutText,
} from "@copypaste/db/rows";

// What each read of a clip returns, as the SQL function each mirrors shapes it, for the doubles in
// ./clip-route-world.ts.

/**
 * Like `channel_subject_of`: what `row`'s channels are of, as a write returns it under the clip's
 * lock (`announce_on`).
 */
export const channelSubjectOf = (
  row: Pick<ChannelSubjectRow, "id" | "burn_after_read" | "encrypted" | "key_id"> & {
    clip_links: readonly Pick<ChannelSubjectRow["clip_links"][number], "link_id" | "kind">[];
  },
): ChannelSubjectRow => ({
  id: row.id,
  burn_after_read: row.burn_after_read,
  encrypted: row.encrypted,
  key_id: row.key_id,
  clip_links: row.clip_links.map(({ link_id, kind }) => ({ link_id, kind })),
});

/**
 * Like `clip_files_of`: the clip with its files pending, or uploaded and not yet expired
 * (`isLiveFile`), as every read loads them.
 */
export function withLoadedFiles<Row extends Pick<ClipWithFiles, "clip_files">>(clip: Row): Row {
  return { ...clip, clip_files: clip.clip_files.filter((f) => !f.uploaded || isLiveFile(f)) };
}

/**
 * Like `find_and_renew_clip`: a clip still as `held` (the same `created_at` and version) comes as
 * its row alone, without its text, state, files or updates; any other comes whole.
 */
export function foundClip(clip: ClipWithFiles, held?: { createdAt: string; version: number }) {
  if (held?.createdAt !== clip.created_at || held.version !== clip.version) {
    return { held: false as const, clip: withLoadedFiles(clip) };
  }
  return { held: true as const, clip: metaOf(clip) };
}

/**
 * Like `find_clip_without_text`: the row without its text, its updates or the request that last
 * changed it, with whether it has a CRDT state, and its files.
 */
export function withoutText(clip: ClipWithFiles): ClipWithoutText {
  const {
    content: _content,
    crdt_state: state,
    crdt_snapshot: _snapshot,
    clip_updates: _updates,
    ...row
  } = withLoadedFiles(clip);
  return { ...row, has_crdt_state: state !== null };
}

/** Like `find_clip_catch_up`: the row without its text, with its snapshot and its updates. */
export function catchUpOf(clip: ClipWithFiles): ClipCatchUpRow {
  const {
    content: _content,
    crdt_state: _state,
    last_save_id: _saveId,
    clip_files: _files,
    ...row
  } = clip;
  return row;
}

/** Like `clip_without_text`: the row alone, without its text, its last save, files or updates. */
export function metaOf(clip: ClipWithFiles): ClipMetaRow {
  const {
    content: _content,
    crdt_state: _state,
    crdt_snapshot: _snapshot,
    last_save_id: _saveId,
    clip_files: _files,
    clip_updates: _updates,
    ...row
  } = clip;
  return row;
}
