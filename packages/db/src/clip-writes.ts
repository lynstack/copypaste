import * as v from "valibot";
import {
  budgetArgs,
  type AddressBudget,
  type ReadBudget,
  readBudgetArgs,
  wholeSaveBudgetArgs,
  type WholeSaveBudget,
} from "./address-budget.ts";
import type { AuthorizedClip } from "./authorized-clip.ts";
import { ChannelSubjectRow } from "./channel-subject.ts";
import type { UpdateRequest } from "./clip-requests.ts";
import type { RevealedClip, ClipKeySlotRow, ClipMetaRow, ClipRow } from "./clip-rows.ts";
import type { DbDriver } from "./db-driver.ts";
import { refusable, type Refused } from "./refusable.ts";

/**
 * A fixed expiry to set, or none to keep the clip while in use for `kept_days`, the site's (the
 * `keep_while_used` trigger).
 */
export type ExpiryChange =
  { expires_at: string; kept_days?: never } | { expires_at: null; kept_days: number };

/**
 * A clip key's entry key pair as a device makes it: the public key, and the private key wrapped
 * by the key's content key.
 */
export type NewEntryKey = { public_key: string; private_key: string };

/** A key slot as a device makes it: the clip's key id and the time are the database's to set. */
export type NewKeySlot = Omit<ClipKeySlotRow, "key_id" | "created_at" | "seq">;

type NewClip = Pick<
  ClipRow,
  | "slug"
  | "content"
  | "crdt_state"
  | "crdt_snapshot"
  | "last_save_id"
  | "encrypted"
  | "key_id"
  | "write_proof_hash"
  | "burn_after_read"
  | "owner_token_hash"
> & {
  /** The slots of an encrypted clip (`write_proof_hash` set), at least one; else null. */
  key_slots: NewKeySlot[] | null;
  /** An encrypted clip's entry key pair; null for an unencrypted one. */
  entry_key: NewEntryKey | null;
} & ExpiryChange;

/**
 * `create_clip`'s result: "ok" with the clip as made; "taken" for its null (another request took
 * the name first); and its refusals ("siteFull", "addressBudgetSpent") as `Refused`.
 */
export type CreateResult = { status: "ok"; clip: ClipRow } | { status: "taken" } | Refused;

/**
 * Creates a clip (`create_clip`), with its key slots, keeping the request `idempotencyKey` with
 * it and spending what it stores from `budget`; refused in a database of `maxDatabaseBytes` or
 * more (null: at no size).
 */
export async function createClip(
  db: DbDriver,
  clip: NewClip,
  idempotencyKey: string | null,
  room: { maxDatabaseBytes: number | null; budget: AddressBudget },
): Promise<CreateResult> {
  const answer = await refusable(
    db.call("create_clip", {
      p_slug: clip.slug,
      p_content: clip.content,
      p_crdt_state: clip.crdt_state,
      p_crdt_snapshot: clip.crdt_snapshot,
      p_last_save_id: clip.last_save_id,
      p_encrypted: clip.encrypted,
      p_key_id: clip.key_id,
      p_write_proof_hash: clip.write_proof_hash,
      p_key_slots: clip.key_slots,
      p_burn_after_read: clip.burn_after_read,
      p_owner_token_hash: clip.owner_token_hash,
      p_expires_at: clip.expires_at,
      ...(clip.expires_at === null ? { p_kept_days: clip.kept_days } : {}),
      ...(clip.entry_key ? { p_entry_key: clip.entry_key } : {}),
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
      ...(room.maxDatabaseBytes === null ? {} : { p_max_database_bytes: room.maxDatabaseBytes }),
      ...budgetArgs(room.budget),
    }),
  );
  if (answer.status === "refused") return answer;
  return answer.data ? { status: "ok", clip: answer.data as ClipRow } : { status: "taken" };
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
  "expires_at",
  "expiry_version",
  "kept_days",
] as const;

type ClipChange = Partial<
  Pick<ClipRow, Exclude<(typeof CLIP_CHANGE_COLUMNS)[number], "expires_at" | "kept_days">>
> &
  (ExpiryChange | { expires_at?: never; kept_days?: never });

/** A change that stores no text: of the clip's settings, its expiry among them. */
type SettingsChange = ClipChange & { content?: never; crdt_state?: never; crdt_snapshot?: never };

/**
 * `update_clip_at_version`'s result: "notAtVersion" for its null (the clip is gone, expired, or at
 * another version).
 */
type UpdateResult = { status: "ok"; clip: ClipMetaRow } | { status: "notAtVersion" };

/** `update_clip_at_version` called with `change` over `clip.version`, spending from `budget`. */
const callUpdate = (
  db: DbDriver,
  clip: Pick<ClipRow, "id" | "version">,
  change: ClipChange,
  request: UpdateRequest | null,
  budget: WholeSaveBudget,
) =>
  db.call("update_clip_at_version", {
    p_clip_id: clip.id,
    p_version: clip.version,
    p_change: change,
    ...(request ? { p_idempotency_key: request.key, p_kind: request.kind } : {}),
    ...wholeSaveBudgetArgs(budget),
  });

const updated = (data: unknown): UpdateResult =>
  data ? { status: "ok", clip: data as ClipMetaRow } : { status: "notAtVersion" };

/**
 * Applies `change`, which stores no text, only if the clip is still at `clip.version`, moving it
 * to the next (`update_clip_at_version`), and keeps `request` (null: none named) with it. A
 * change of the text goes through `updateClipWithinBudget`.
 */
export async function updateClipAtVersion(
  db: DbDriver,
  clip: Pick<ClipRow, "id" | "version">,
  change: SettingsChange,
  request: UpdateRequest | null,
): Promise<UpdateResult> {
  return updated(await callUpdate(db, clip, change, request, null));
}

/**
 * Applies `change` as `updateClipAtVersion` does, spending what it adds to what the clip stores,
 * and what it writes of the clip's text, from `budget`: past either, the function's refusal
 * ("addressBudgetSpent") as `Refused`, with nothing changed.
 */
export async function updateClipWithinBudget(
  db: DbDriver,
  clip: Pick<ClipRow, "id" | "version">,
  change: ClipChange,
  request: UpdateRequest | null,
  budget: WholeSaveBudget,
): Promise<UpdateResult | Refused> {
  const answer = await refusable(callUpdate(db, clip, change, request, budget));
  return answer.status === "refused" ? answer : updated(answer.data);
}

/** Deletes a clip only if it is still expired (`delete_expired_clip`); resolves whether it did. */
export async function deleteExpiredClip(db: DbDriver, clipId: string): Promise<boolean> {
  const data = await db.call("delete_expired_clip", { p_clip_id: clipId });
  return data === true;
}

/**
 * `burn_on_reveal`'s result: "ok" with the clip, burned or, when its `burn_after_read` is false,
 * kept (the setting was turned off meanwhile); "gone" for its null (another reader won, or the
 * clip was deleted); and its refusals ("encryption", "notFound") as `Refused`.
 */
export type RevealResult = { status: "ok"; clip: RevealedClip } | { status: "gone" } | Refused;

/**
 * Reveals the clip, deleting it when it burns after reading (`burn_on_reveal`): `expectKeyId` is
 * the key the reader checked its passphrase against, null for an unencrypted clip. The clip is
 * spent from `reads` first, and stays unread past it.
 */
export async function burnOnReveal(
  db: DbDriver,
  clipId: string,
  expectKeyId: string | null,
  deleteAfter: Date,
  idempotencyKey: string | null,
  reads: ReadBudget,
): Promise<RevealResult> {
  const answer = await refusable(
    db.call("burn_on_reveal", {
      p_clip_id: clipId,
      p_expect_key_id: expectKeyId,
      p_delete_after: deleteAfter.toISOString(),
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
      ...readBudgetArgs(reads),
    }),
  );
  if (answer.status === "refused") return answer;
  return answer.data ? { status: "ok", clip: answer.data as RevealedClip } : { status: "gone" };
}

const DeleteResult = v.variant("status", [
  v.object({ status: v.literal("ok"), announce_on: ChannelSubjectRow }),
  v.object({ status: v.literal("gone") }),
  v.object({ status: v.literal("changed") }),
]);
/**
 * `delete_clip_as_authorized`'s result: "ok" with the clip as it was deleted (`announce_on`),
 * whose channels its devices are on; "gone" or "changed" as `AuthorizedResult` says.
 */
export type DeleteResult = v.InferOutput<typeof DeleteResult>;

/** Deletes the clip as authorized (`delete_clip_as_authorized`), its files queued for now. */
export async function deleteClipAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  idempotencyKey: string | null,
): Promise<DeleteResult> {
  const data = await db.call("delete_clip_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_delete_after: new Date().toISOString(),
    ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
  });
  return v.parse(DeleteResult, data);
}
