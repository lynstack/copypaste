import type { ClipMetaRow, ClipRow, ClipUpdateRow, UploadedFileRow } from "@copypaste/db/rows";
import type { CatchUp, ClipFile, ClipMeta, ClipPayload, ClipSealed } from "@copypaste/protocol/api";
import type { ServerDeps } from "./server-deps.ts";

/** Download link for a stored file, served as an attachment (`StorageDriver.downloadUrl`). */
export function signedFileUrl(
  deps: ServerDeps,
  path: string,
  expiresInSeconds: number,
): Promise<string> {
  return deps.storage().downloadUrl(path, expiresInSeconds);
}

/** `url`, when given, is a signed download link to include. */
export function toFile(row: UploadedFileRow, url?: string): ClipFile {
  return {
    id: row.id,
    name: row.name,
    mime: row.mime,
    size: Number(row.size),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    ...(url ? { url } : {}),
  };
}

/**
 * The full clip, content and the updates past its state included (none for a clip just
 * created); the caller has already checked read access.
 */
export function toPayload(
  clip: Omit<ClipRow, "owner_token_hash" | "last_save_id" | "crdt_snapshot"> & {
    clip_updates?: Pick<ClipUpdateRow, "crdt_update">[];
  },
  files: ClipFile[],
  owner: boolean,
): ClipPayload {
  return {
    slug: clip.slug,
    content: clip.content,
    state: clip.crdt_state,
    updates: (clip.clip_updates ?? []).map((u) => u.crdt_update),
    encrypted: clip.encrypted,
    salt: clip.salt,
    keyKind: clip.key_kind,
    kdfIterations: clip.kdf_iterations,
    burnAfterRead: clip.burn_after_read,
    version: clip.version,
    burnVersion: clip.burn_version,
    expiryVersion: clip.expiry_version,
    createdAt: clip.created_at,
    updatedAt: clip.updated_at,
    expiresAt: shownExpiry(clip),
    keptDays: clip.kept_days,
    isOwner: owner,
    files,
  };
}

/**
 * The expiry a page shows: null for a clip kept while in use, whose expiry moves with each open
 * and write.
 */
function shownExpiry(clip: Pick<ClipRow, "expires_at" | "kept_while_used">): string | null {
  return clip.kept_while_used ? null : clip.expires_at;
}

/** The clip without its content, for an update the client doesn't need echoed back. */
export function toMeta(clip: ClipMetaRow, files: ClipFile[], owner: boolean): ClipMeta {
  return {
    slug: clip.slug,
    encrypted: clip.encrypted,
    salt: clip.salt,
    keyKind: clip.key_kind,
    kdfIterations: clip.kdf_iterations,
    burnAfterRead: clip.burn_after_read,
    version: clip.version,
    burnVersion: clip.burn_version,
    expiryVersion: clip.expiry_version,
    createdAt: clip.created_at,
    updatedAt: clip.updated_at,
    expiresAt: shownExpiry(clip),
    keptDays: clip.kept_days,
    isOwner: owner,
    files,
  };
}

/**
 * What a text save refused as behind `clip` lacks: its stored state's snapshot and the updates
 * on top of it. Undefined without a snapshot (a state saved without one, or none): the device
 * then loads the clip. The caller has already checked read access.
 */
export function toCatchUp(
  clip: Pick<ClipRow, "version" | "created_at" | "crdt_snapshot"> & {
    clip_updates: Pick<ClipUpdateRow, "crdt_update">[];
  },
): CatchUp | undefined {
  if (clip.crdt_snapshot === null) return undefined;
  return {
    version: clip.version,
    createdAt: clip.created_at,
    snapshot: clip.crdt_snapshot,
    updates: clip.clip_updates.map((u) => u.crdt_update),
  };
}

/**
 * What a non-owner sees of an unrevealed burn-after-read clip: no text, but enough of its key
 * to tell a passphrase or a link's key is right before the reveal deletes it (`keyCheck`, a known
 * text sealed under it, and how the key is made). Anyone with the link could reveal it and try
 * passphrases on the text the same way.
 */
export function toSealed(clip: ClipMetaRow): ClipSealed {
  const sealed = {
    slug: clip.slug,
    sealed: true as const,
    createdAt: clip.created_at,
    expiresAt: shownExpiry(clip),
  };
  if (!clip.encrypted) {
    const noKey = { salt: null, keyCheck: null, keyKind: null, kdfIterations: null };
    return { ...sealed, encrypted: false, ...noKey };
  }
  const { salt, key_check: keyCheck, key_kind: keyKind, kdf_iterations: kdfIterations } = clip;
  // Every encrypted clip has all three (`clips_salt_iff_encrypted`,
  // `clips_key_check_iff_encrypted`, `clips_key_kind_iff_encrypted`).
  if (salt === null || keyCheck === null || keyKind === null) {
    throw new Error("An encrypted clip has no salt, key check or key kind");
  }
  const keyed = { ...sealed, encrypted: true as const, salt, keyCheck };
  if (keyKind === "link") return { ...keyed, keyKind, kdfIterations: null };
  // A passphrase's key has its count (`clips_kdf_iterations_iff_passphrase`).
  if (kdfIterations === null) throw new Error("A passphrase's key has no iteration count");
  return { ...keyed, keyKind, kdfIterations };
}
