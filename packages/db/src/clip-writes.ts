import * as v from "valibot";
import { AuthorizedResult, type AuthorizedClip } from "./authorized-clip.ts";
import type { BurnedClip, ClipMetaRow, ClipRow } from "./clip-rows.ts";
import { DbError, type DbDriver } from "./db-driver.ts";

/** The SQLSTATE the database raises a refusal with, its code in the hint. */
const REFUSED_CODE = "PT409";

/** A write the database refused (`REFUSED_CODE`): why, and the refusal's code from the hint. */
type Refused = { status: "refused"; reason: string; code: string | null };

/** `call`'s answer, or the refusal it was raised with; any other error is thrown. */
async function refusable<T>(call: Promise<T>): Promise<{ status: "answered"; data: T } | Refused> {
  return call.then(
    (data) => ({ status: "answered" as const, data }),
    (error: unknown) => {
      if (!(error instanceof DbError && error.code === REFUSED_CODE)) throw error;
      return { status: "refused" as const, reason: error.message, code: error.hint };
    },
  );
}

/**
 * A fixed expiry to set, or none to keep the clip while in use for `kept_days`, the site's (the
 * `keep_while_used` trigger).
 */
export type ExpiryChange =
  { expires_at: string; kept_days?: never } | { expires_at: null; kept_days: number };

type NewClip = Pick<
  ClipRow,
  | "slug"
  | "content"
  | "crdt_state"
  | "crdt_snapshot"
  | "last_save_id"
  | "encrypted"
  | "salt"
  | "key_check"
  | "key_kind"
  | "kdf_iterations"
  | "burn_after_read"
  | "owner_token_hash"
> &
  ExpiryChange;

/**
 * Creates a clip (`create_clip`), keeping the request `idempotencyKey` with it; null when another
 * request took the name first.
 */
export async function createClip(
  db: DbDriver,
  clip: NewClip,
  idempotencyKey: string | null,
): Promise<ClipRow | null> {
  const data = await db.call("create_clip", {
    p_slug: clip.slug,
    p_content: clip.content,
    p_crdt_state: clip.crdt_state,
    p_crdt_snapshot: clip.crdt_snapshot,
    p_last_save_id: clip.last_save_id,
    p_encrypted: clip.encrypted,
    p_salt: clip.salt,
    p_key_check: clip.key_check,
    p_key_kind: clip.key_kind,
    p_kdf_iterations: clip.kdf_iterations,
    p_burn_after_read: clip.burn_after_read,
    p_owner_token_hash: clip.owner_token_hash,
    p_expires_at: clip.expires_at,
    ...(clip.expires_at === null ? { p_kept_days: clip.kept_days } : {}),
    ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
  });
  return (data as ClipRow | null) ?? null;
}

/**
 * The columns an update may change (`clip_change_columns` in SQL holds the same, a test checks
 * both); the version and `updated_at` move on by themselves.
 */
export const CLIP_CHANGE_COLUMNS = [
  "content",
  "crdt_state",
  "crdt_snapshot",
  "last_save_id",
  "snapshot_version",
  "burn_after_read",
  "burn_version",
  "encrypted",
  "salt",
  "key_check",
  "key_kind",
  "kdf_iterations",
  "expires_at",
  "expiry_version",
  "kept_days",
] as const;

type ClipChange = Partial<
  Pick<ClipRow, Exclude<(typeof CLIP_CHANGE_COLUMNS)[number], "expires_at" | "kept_days">>
> &
  (ExpiryChange | { expires_at?: never; kept_days?: never });

/**
 * `update_clip_at_version`'s answer: "notAtVersion" for its null (the clip is gone, expired, or at
 * another version); "refused": a trigger's refusal (a file registered meanwhile), with its message
 * and refusal code (null if none).
 */
type UpdateResult = { status: "ok"; clip: ClipMetaRow } | { status: "notAtVersion" } | Refused;

/**
 * Applies `change` only if the clip is still at `clip.version`, moving it to the next
 * (`update_clip_at_version`), and keeps the request `idempotencyKey` with it.
 */
export async function updateClipAtVersion(
  db: DbDriver,
  clip: Pick<ClipRow, "id" | "version">,
  change: ClipChange,
  idempotencyKey: string | null,
): Promise<UpdateResult> {
  const answer = await refusable(
    db.call("update_clip_at_version", {
      p_clip_id: clip.id,
      p_version: clip.version,
      p_change: change,
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
    }),
  );
  if (answer.status === "refused") return answer;
  return answer.data
    ? { status: "ok", clip: answer.data as ClipMetaRow }
    : { status: "notAtVersion" };
}

/** Deletes a clip only if it is still expired (`delete_expired_clip`); resolves whether it did. */
export async function deleteExpiredClip(db: DbDriver, clipId: string): Promise<boolean> {
  const data = await db.call("delete_expired_clip", { p_clip_id: clipId });
  return data === true;
}

/**
 * `burn_clip`'s answer: "gone" for its null (another reader won, or the clip was deleted), and its
 * refusals ("encryption", "notFound") as `Refused`.
 */
export type BurnResult = { status: "ok"; clip: BurnedClip } | { status: "gone" } | Refused;

/**
 * Reveals the clip, deleting it when it burns after reading (`burn_clip`): `expectSalt` is the
 * key the reader checked its passphrase against, null for a plain clip.
 */
export async function burnClip(
  db: DbDriver,
  clipId: string,
  expectSalt: string | null,
  deleteAfter: Date,
  idempotencyKey: string | null,
): Promise<BurnResult> {
  const answer = await refusable(
    db.call("burn_clip", {
      p_clip_id: clipId,
      p_expect_salt: expectSalt,
      p_delete_after: deleteAfter.toISOString(),
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
    }),
  );
  if (answer.status === "refused") return answer;
  return answer.data ? { status: "ok", clip: answer.data as BurnedClip } : { status: "gone" };
}

/** Deletes the clip as authorized (`delete_clip_as_authorized`), its files queued for now. */
export async function deleteClipAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  idempotencyKey: string | null,
): Promise<AuthorizedResult> {
  const data = await db.call("delete_clip_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_delete_after: new Date().toISOString(),
    ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
  });
  return v.parse(AuthorizedResult, data);
}
