import type { NewKeySlot } from "@copypaste/db/queries";
import type {
  ClipLinkRow,
  ClipMetaRow,
  ClipRow,
  ClipUpdateRow,
  UploadedFileRow,
} from "@copypaste/db/rows";
import type {
  CatchUp,
  ClipFile,
  ClipLocked,
  ClipMeta,
  ClipPayload,
  ClipSealed,
} from "@copypaste/protocol/api";
import { requireFileStore } from "./file-store.ts";
import { toKeySlot } from "./key-slots.ts";
import { channelMark } from "./live-sync/channel-topics.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Download link for a stored file, served as an attachment (`StorageDriver.downloadUrl`); throws
 * the refusal `filesOff` on a host that runs without a file store.
 */
export function signedFileUrl(
  deps: ServerDeps,
  path: string,
  expiresInSeconds: number,
): Promise<string> {
  return requireFileStore(deps).downloadUrl(path, expiresInSeconds);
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
    wrappedKey: row.wrapped_key,
    ...(url ? { url } : {}),
  };
}

/**
 * The full clip, content, key slots and the updates past its state included (none for a clip
 * just created, whose slots are those it was created with); the caller has already checked read
 * access.
 */
export function toPayload(
  clip: Omit<
    ClipRow,
    "owner_token_hash" | "write_proof_hash" | "last_save_id" | "crdt_snapshot"
  > & {
    clip_key_slots: NewKeySlot[];
    clip_links: Pick<ClipLinkRow, "link_id" | "kind">[];
    clip_updates?: Pick<ClipUpdateRow, "crdt_update">[];
    pending_entries: number;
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
    keyId: clip.key_id,
    pendingEntries: clip.pending_entries,
    keySlots: clip.clip_key_slots.map(toKeySlot),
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
    channel: channelMark(clip),
    links: clip.clip_links.map((l) => ({ linkId: l.link_id, kind: l.kind })),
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
    keyId: clip.key_id,
    pendingEntries: clip.pending_entries,
    keySlots: clip.clip_key_slots.map(toKeySlot),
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
    channel: channelMark(clip),
    links: clip.clip_links.map((l) => ({ linkId: l.link_id, kind: l.kind })),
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
 * What a requester proving none of an encrypted clip's key sees of it (`ClipLocked`): its key id
 * and slots, to open it with, but no ciphertext, and not whether it burns after reading.
 */
export function toLocked(clip: ClipMetaRow & { key_id: string }): ClipLocked {
  return {
    slug: clip.slug,
    locked: true,
    createdAt: clip.created_at,
    version: clip.version,
    expiresAt: shownExpiry(clip),
    keyId: clip.key_id,
    keySlots: clip.clip_key_slots.map(toKeySlot),
  };
}

/**
 * What a requester who may not read a burn-after-read clip's text before its reveal sees of it
 * (`ClipSealed`): no text, but an encrypted clip's key id and slots, as its whole clip has them.
 */
export function toSealed(clip: ClipMetaRow): ClipSealed {
  const sealed = {
    slug: clip.slug,
    sealed: true as const,
    createdAt: clip.created_at,
    version: clip.version,
    expiresAt: shownExpiry(clip),
  };
  if (!clip.encrypted) return { ...sealed, encrypted: false, keyId: null };
  // An encrypted clip has its key id (`clips_key_id_iff_encrypted`).
  if (clip.key_id === null) throw new Error("An encrypted clip has no key id");
  const keySlots = clip.clip_key_slots.map(toKeySlot);
  return { ...sealed, encrypted: true, keyId: clip.key_id, keySlots };
}
