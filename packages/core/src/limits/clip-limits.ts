/** Minutes the expiry control offers to add. */
export const EXTEND_OPTIONS = [15, 60, 24 * 60] as const;

/**
 * Encrypted text, and each chunk of an encrypted file, carries a 12-byte IV and a 16-byte auth tag
 * on top of the plaintext.
 */
export const ENCRYPTION_OVERHEAD_BYTES = 28;
/** The base64 length of `plainBytes` encrypted: the stored size of a sealed text or doc. */
export const sealedBase64Bytes = (plainBytes: number) =>
  4 * Math.ceil((plainBytes + ENCRYPTION_OVERHEAD_BYTES) / 3);
/**
 * The bytes of a file each chunk of an encrypted one holds, but its last, which holds the rest
 * (none, of an empty file): each chunk is encrypted on its own, so a file is sealed and opened as
 * a stream.
 */
export const FILE_CHUNK_BYTES = 64 * 1024;
/** The stored size of a whole chunk of an encrypted file. */
export const SEALED_FILE_CHUNK_BYTES = FILE_CHUNK_BYTES + ENCRYPTION_OVERHEAD_BYTES;
/** The stored size of a file of `plainBytes`, encrypted: its chunks, at least one. */
export const sealedFileBytes = (plainBytes: number) =>
  plainBytes + ENCRYPTION_OVERHEAD_BYTES * Math.max(1, Math.ceil(plainBytes / FILE_CHUNK_BYTES));
/**
 * The size of the file an encrypted one of `sealedBytes` holds: `sealedFileBytes`' inverse, and 0
 * for a size no file is sealed to (less than a chunk's IV and tag), which opens as nothing.
 */
export const plainFileBytes = (sealedBytes: number) =>
  Math.max(
    0,
    sealedBytes - ENCRYPTION_OVERHEAD_BYTES * Math.ceil(sealedBytes / SEALED_FILE_CHUNK_BYTES),
  );
/**
 * The most bytes of a clip's CRDT state (`@copypaste/crdt`) any site keeps, before encryption; a
 * site keeps `maxCrdtStateBytes` of one, and a bigger one is seeded anew.
 */
export const MAX_CRDT_STATE_BYTES = 2 * 1024 * 1024;
/**
 * The stored size of the largest state any site keeps: base64 of its ciphertext. The database
 * enforces it (`clips_crdt_state_size`), and the API a site's own (`maxStoredCrdtStateBytes`).
 */
export const MAX_STORED_CRDT_STATE_BYTES = sealedBase64Bytes(MAX_CRDT_STATE_BYTES);
/**
 * The changes a clip's text holds past its stored state (`clip_updates`), each saved as one
 * update: at most this many, and at most `maxStoredCrdtStateBytes` together, the cap on one
 * too. Past either, a save is refused until a device folds them into the state. The database
 * enforces both (`append_clip_update_as_authorized`, `clip_updates_size`).
 */
export const MAX_LOG_UPDATES = 500;
/** A device folds the updates into the stored state once they reach this many, or these bytes. */
export const FOLD_AFTER_UPDATES = 50;
export const FOLD_AFTER_BYTES = 256 * 1024;
/**
 * Bytes of a saved doc's snapshot as sent with the save (base64, encrypted when the clip is). It
 * grows with each page load that edited the clip and each run of deleted text; a client leaves
 * out a bigger one.
 */
export const MAX_SNAPSHOT_BYTES = 64 * 1024;
/**
 * Bytes of a caret and selection as a device sends them (base64, encrypted when the clip is):
 * two Yjs relative positions, each a few dozen bytes.
 */
export const MAX_SEALED_CURSOR_BYTES = 1024;
/**
 * Bytes of a change sent over the live-sync channel (base64, encrypted when the clip is): the
 * realtime service caps a message at 256 KB on its free plan. A larger typed change reaches the
 * other devices through its save; a larger stored update, through a load.
 */
export const BROADCAST_MAX_BYTES = 200 * 1024;
/** Whether `update`, a change as sent (base64), fits a live-sync message. */
export const fitsBroadcast = (update: string) => update.length <= BROADCAST_MAX_BYTES;
/** The largest request body the server takes: Vercel's limit for a function, 4.5 MB. */
export const MAX_REQUEST_BODY_BYTES = 4.5 * 1000 * 1000;
/**
 * UTF-16 code units of a file's name, and of its type, as the API counts them. The database's
 * checks (`clip_files_name_length`, `clip_files_mime_length`) count code points, never more.
 */
export const MAX_FILE_NAME_LENGTH = 2048;
export const MAX_MIME_LENGTH = 200;
/** How long a signed download URL of a clip's file stays valid. */
export const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;
/** How long a pre-signed upload URL stays valid. */
export const UPLOAD_URL_TTL_SECONDS = 15 * 60;
/**
 * How long after registering an upload may still be confirmed (its `confirm_by`); then the
 * cleanup drops its row, and its object once `UPLOAD_LANDS_WITHIN_SECONDS` more have passed.
 */
export const UPLOAD_CONFIRM_SECONDS = UPLOAD_URL_TTL_SECONDS + 15 * 60;
/**
 * How long past its `confirm_by` an upload may still complete: the store checks a link only as an
 * upload starts, so one begun at the link's end may take this long (4 GB at about 0.4 Mbps), and
 * its key stays queued for deletion until then (`register_clip_file_as_authorized`).
 */
export const UPLOAD_LANDS_WITHIN_SECONDS = 24 * 60 * 60;
/**
 * How long after a confirmation begins copying an upload the copy may still complete: the store
 * may finish one after the request gave up on it (`S3_COPY_TIMEOUT_MS`), so its key stays queued
 * for deletion at least this long (`begin_clip_file_copy_as_authorized`).
 */
export const COPY_LANDS_WITHIN_SECONDS = 60 * 60;

/** Grace period so a burn-after-read reader can still download attached files. */
export const BURN_FILE_GRACE_MINUTES = 10;
/** `BURN_FILE_GRACE_MINUTES`, in ms. */
export const BURN_FILE_GRACE_MS = BURN_FILE_GRACE_MINUTES * 60_000;
/** Until when (ms) a clip burned at `burnedAt` (ms) keeps its files downloadable. */
export const burnedFilesUntil = (burnedAt: number) => burnedAt + BURN_FILE_GRACE_MS;

/** Names shorter than this get an "easy to guess" warning. */
export const SHORT_SLUG_WARNING_LENGTH = 12;

/**
 * How long the server keeps a write by its `Idempotency-Key`, to respond to a retry sent after a
 * lost response; past it, a retry is handled as a new request. The database (`record_clip_request`)
 * holds the same number.
 */
export const IDEMPOTENCY_KEY_TTL_HOURS = 24;

/**
 * Supabase Free's database size, in bytes as it counts them: an organization that stays past it
 * may have its projects' API refused, every save with it. The default of the size the daily
 * cleanup warns near, and no clip is made close to (`DATABASE_FULL_SHARE`, `@copypaste/config`).
 */
export const DEFAULT_DATABASE_SIZE_LIMIT_BYTES = 500_000_000;
/**
 * What the store may hold of a site's files by default, in bytes as stores count them (what
 * counts: docs/configuration.md), with room within R2's free 10 GB for what goes past it for a
 * while. Past it, new uploads are refused (`storageFull`).
 */
export const DEFAULT_FILE_STORAGE_LIMIT_BYTES = 8_000_000_000;
/** The share of the database's size limit the daily cleanup warns at. */
export const DATABASE_SIZE_WARN_SHARE = 0.8;
/** The share of the file storage's limit the daily cleanup warns at. */
export const FILE_STORAGE_WARN_SHARE = 0.8;
/**
 * The share of the database's size limit past which no clip is created (`siteFull`): the rest is
 * room for the clips that exist to keep saving.
 */
export const DATABASE_FULL_SHARE = 0.9;
/**
 * What a new clip, or a file registered, spends of its address's budget beside the bytes it
 * sends, for the rows it makes. `create_clip` and `register_clip_file_as_authorized` in SQL hold
 * the same number.
 */
export const CLIP_ROW_BYTES = 1024;
/**
 * What a host that reads its clients' addresses holds each to: the request header its reverse
 * proxy writes the address in, and the bytes one address may, in a day, register in uploads, add
 * to what clips store in the database, write in saves of a clip's whole text, and be sent of
 * clips' text; with what the site sends every address together (null: no cap).
 */
export type AddressBudgets = {
  header: string;
  dailyFileBytes: number;
  dailyClipBytes: number;
  dailyRewriteBytes: number;
  dailyReadBytes: number;
  siteDailyReadBytes: number | null;
};
/**
 * What one client address may register in uploads in a day by default, in bytes: past it, its
 * uploads are refused (`addressBudgetSpent`).
 */
export const DEFAULT_ADDRESS_DAILY_FILE_BYTES = 500_000_000;
/**
 * What the writes of one client address may add to what clips store in the database in a day by
 * default, in bytes: past it, they are refused (`addressBudgetSpent`).
 */
export const DEFAULT_ADDRESS_DAILY_CLIP_BYTES = 50_000_000;
/**
 * What the saves of one client address may write of clips' whole texts in a day by default, in
 * bytes, whatever they replace: past it, they are refused (`addressBudgetSpent`). With what its
 * writes may add, two days of it stay below what stops new clips in a database of the default
 * limit (`DATABASE_FULL_SHARE`): one address can spend two between two nightly vacuums, a day's
 * before midnight and the next one's after.
 */
export const DEFAULT_ADDRESS_DAILY_REWRITE_BYTES = 150_000_000;
/**
 * What one client address may be sent of clips in a day by default, in bytes: past it, its reads
 * are refused (`addressReadsSpent`). A month of it stays within what Supabase Free sends in
 * one, `SUPABASE_FREE_MONTHLY_EGRESS_BYTES`, so one address never spends that alone.
 */
export const DEFAULT_ADDRESS_DAILY_READ_BYTES = 150_000_000;
/** What a Supabase Free organization may send in a month, past which its API may be refused. */
export const SUPABASE_FREE_MONTHLY_EGRESS_BYTES = 5_000_000_000;
