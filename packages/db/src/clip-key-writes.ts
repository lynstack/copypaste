import { wholeSaveBudgetArgs, type WholeSaveBudget } from "./address-budget.ts";
import type { AuthorizedClip } from "./authorized-clip.ts";
import type { NewClipLink } from "./clip-links.ts";
import type { ClipMetaRow } from "./clip-rows.ts";
import type { NewEntryKey, NewKeySlot } from "./clip-writes.ts";
import type { DbDriver } from "./db-driver.ts";
import { refusable, type Refused } from "./refusable.ts";

/**
 * `add_key_slot_as_authorized`'s result: "ok" with the clip as changed, without its text; "gone"
 * (no clip, or expired), "changed" (its burn-after-read moved), "replayed" (the clip holds the
 * record of this request's `idempotencyKey`: another copy of it committed first), "encryption" (not
 * encrypted under the key named), "slotTaken" (the clip has a slot of that id, which another
 * request added) or "full" (no room for a slot of that kind). A malformed slot raises the
 * database's error (`insert_key_slots`).
 */
export type AddKeySlotResult =
  | { status: "ok"; clip: ClipMetaRow }
  | { status: "gone" | "changed" | "replayed" | "encryption" | "slotTaken" | "full" };

/**
 * Adds `slot` to an encrypted clip under `expectKeyId`, moving its version on
 * (`add_key_slot_as_authorized`), and keeps the request `idempotencyKey` with it.
 */
export async function addKeySlotAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  expectKeyId: string,
  slot: NewKeySlot,
  idempotencyKey: string | null,
): Promise<AddKeySlotResult> {
  const data = await db.call("add_key_slot_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_expect_key_id: expectKeyId,
    p_slot: slot,
    ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
  });
  return data as AddKeySlotResult;
}

/** The whole text of a clip as a rekey seals it again, each column as a whole save sets it. */
export type RekeyText = {
  content: string;
  crdt_state: string | null;
  crdt_snapshot: string | null;
  last_save_id: string | null;
};

/**
 * A clip's new key: its id, its write proof's hash, its slots (at least one), each live file's
 * key wrapped under it, by file id, and its entry key pair.
 */
export type NewClipKey = {
  keyId: string;
  writeProofHash: string;
  slots: NewKeySlot[];
  fileKeys: Record<string, string>;
  entryKey: NewEntryKey;
};

/**
 * `rekey_clip_as_authorized`'s result: "ok" with the clip as changed, without its text; "gone",
 * "changed", "encryption" (not under the key named), "stale" (at another version),
 * "slotsChanged" (other slots than those named), "linksChanged" (the links sent replace other
 * kinds than the clip holds), "filesChanged" (the file keys name other files than its live
 * ones) or "entriesPending" (it holds entries, which a device merges or drops first); and a
 * refusal ("filesBlockEncryption", a trigger's: encryption turned on or off with live files;
 * "addressBudgetSpent"). A
 * malformed request raises the database's error: a new key under the clip's key id among them.
 */
export type RekeyResult =
  | { status: "ok"; clip: ClipMetaRow }
  | {
      status:
        | "gone"
        | "changed"
        | "encryption"
        | "stale"
        | "slotsChanged"
        | "linksChanged"
        | "filesChanged"
        | "entriesPending";
    }
  | Refused;

/**
 * Gives the clip at `clip.version`, under the key `expected.keyId` (null: unencrypted) with the
 * slots `expected.slotIds` (none for an unencrypted clip), the key `key` (null: none), its whole
 * text `text` sealed under it (`rekey_clip_as_authorized`): replaces its slots, and its links by
 * `links` (a new one in place of each it holds, of its kind, made under the new key), wraps its
 * live files' keys again, deletes its file rows no longer live, folds its updates, moves its
 * version on once, keeps the request `idempotencyKey` with it, and spends what its new text
 * adds to what the clip stores, and what it writes, from `budget`.
 */
export async function rekeyClipAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip & { version: number },
  expected: { keyId: string | null; slotIds: readonly string[] },
  text: RekeyText,
  key: NewClipKey | null,
  links: readonly NewClipLink[],
  idempotencyKey: string | null,
  budget: WholeSaveBudget,
): Promise<RekeyResult> {
  const answer = await refusable(
    db.call("rekey_clip_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: clip.burn_after_read,
      p_version: clip.version,
      p_expect_key_id: expected.keyId,
      p_expect_slot_ids: [...expected.slotIds],
      p_change: text,
      p_new_key_id: key?.keyId ?? null,
      p_write_proof_hash: key?.writeProofHash ?? null,
      p_key_slots: key?.slots ?? null,
      p_file_keys: key?.fileKeys ?? null,
      p_links: [...links],
      ...(key ? { p_entry_key: key.entryKey } : {}),
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
      ...wholeSaveBudgetArgs(budget),
    }),
  );
  if (answer.status === "refused") return answer;
  return answer.data as RekeyResult;
}
