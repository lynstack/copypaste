import type { SiteLimits } from "../limits/index.ts";

/** Bytes of no known type: the default, and the type every encrypted file is recorded with. */
export const OPAQUE_MIME = "application/octet-stream";

/**
 * Where the upload link of the file registered at `storagePath` writes: a key of its own, which a
 * confirmation copies from (`copyPathOf`), so the link, valid for a while past the confirmation,
 * can't change what a confirmed file holds.
 */
export const uploadPathOf = (storagePath: string) => `${storagePath}.upload`;

/**
 * Where one confirmation (`attempt`, a fresh UUID) copies the upload of the file registered at
 * `storagePath`: a key of its own, which no link writes. The confirmation the database takes
 * records its key as the file's, so one racing it, copying the upload later, changes nothing.
 */
export const copyPathOf = (storagePath: string, attempt: string) => `${storagePath}.${attempt}`;

/** What a file row says of whether it counts as the clip's (`isLiveFile`). */
export type FileLiveness = { uploaded: boolean; confirm_by: string; expires_at: string | null };

/**
 * Whether a file row counts as the clip's at `now` (ms): uploaded and not yet expired
 * (`expires_at`), or pending while it may still be confirmed (`confirm_by`). `clip_file_is_live`
 * in SQL holds the same; both run live-file-cases.ts.
 */
export function isLiveFile(file: FileLiveness, now = Date.now()): boolean {
  const until = file.uploaded ? file.expires_at : file.confirm_by;
  return until !== null && Date.parse(until) > now;
}

/** An uploaded file as the API shows it, as the row `isLiveFile` reads. */
export const shownFileLiveness = (file: {
  createdAt: string;
  expiresAt: string;
}): FileLiveness => ({
  uploaded: true,
  confirm_by: file.createdAt,
  expires_at: file.expiresAt,
});

/**
 * Whether the files attached to a clip block a change of its key, which they wouldn't follow:
 * any of `files` live at `now` (`isLiveFile`), pending ones that may still be confirmed included,
 * as the database's trigger counts them; or any of `uploading`, uploads under way that `files`
 * doesn't hold yet. One confirmed after the switch would be in the wrong format.
 */
export function keyChangeBlockedByFiles(
  files: readonly FileLiveness[],
  { now = Date.now(), uploading = 0 }: { now?: number; uploading?: number } = {},
): boolean {
  return uploading > 0 || files.some((file) => isLiveFile(file, now));
}

/** How files offered to a clip split by the site's file limits, each kept in the order given. */
export type FileAdmission<T> = {
  /** Those that may be attached: neither empty nor too large, while the clip has room. */
  admitted: T[];
  /** Those of no bytes, which the server refuses (`emptyFile`). */
  empty: T[];
  /** Those past `maxFileBytes` (`fileTooLarge`). */
  tooBig: T[];
  /** How many that fit would take the clip past `maxFiles` (`filesFull`): the last offered. */
  overCount: number;
};

/**
 * Splits `files` offered to a clip that holds `held` files (uploads in progress included) by the
 * site's `limits`, as the server refuses them. With `limits` null (not known yet) only empty files
 * are left out: the server decides the rest.
 */
export function splitByFileLimits<T extends { size: number }>(
  files: readonly T[],
  held: number,
  limits: Pick<SiteLimits, "maxFileBytes" | "maxFiles"> | null,
): FileAdmission<T> {
  const maxBytes = limits?.maxFileBytes ?? Number.POSITIVE_INFINITY;
  const room = limits ? Math.max(0, limits.maxFiles - held) : Number.POSITIVE_INFINITY;
  const fitting = files.filter((f) => f.size > 0 && f.size <= maxBytes);
  const admitted = fitting.slice(0, room);
  return {
    admitted,
    empty: files.filter((f) => f.size === 0),
    tooBig: files.filter((f) => f.size > maxBytes),
    overCount: fitting.length - admitted.length,
  };
}
