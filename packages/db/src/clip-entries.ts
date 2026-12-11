import {
  budgetArgs,
  type AddressBudget,
  type ReadBudget,
  readBudgetArgs,
} from "./address-budget.ts";
import type { AuthorizedClip } from "./authorized-clip.ts";
import type { ChannelSubjectRow } from "./channel-subject.ts";
import type { ClipLinkRow } from "./clip-links.ts";
import type { DbDriver } from "./db-driver.ts";
import { readOrRefused, refusable, type Refused } from "./refusable.ts";

/**
 * An entry a clip holds unmerged, as `find_clip_entries` lists it: its place in the order sent
 * (`seq`), and its text as written (`key_id` null), or sealed to the entry public key of the clip
 * key `key_id`.
 */
export type ClipEntryRow = { seq: number; key_id: string | null; entry: string };

/**
 * A clip's unmerged entries, oldest first, its key's id and entry key pair, the private key
 * wrapped by its content key (null on an unencrypted clip), and the links it held as the entries
 * were read.
 */
export type ClipEntries = {
  entry_key: { key_id: string; public_key: string; private_key: string } | null;
  entries: ClipEntryRow[];
  links: ClipLinkRow[];
};

/**
 * The entries the clip `clipId` holds unmerged (`find_clip_entries`), spent from `reads` first;
 * null for no clip. Throws `ReadRefused` past `reads`.
 */
export async function findClipEntries(
  db: DbDriver,
  clipId: string,
  reads: ReadBudget,
): Promise<ClipEntries | null> {
  const data = await readOrRefused(
    db.call("find_clip_entries", { p_clip_id: clipId, ...readBudgetArgs(reads) }),
  );
  return (data as ClipEntries | null) ?? null;
}

/** The entries a device read and merges or drops: up to `through` (a seq), `count` of them. */
export type TakenEntries = { through: number; count: number };

/**
 * `send_clip_entry_as_authorized`'s result: "ok" with the entry's seq, the clip's name and the
 * clip as it is (`announce_on`), whose channels its devices are on; "gone" (no clip, or expired),
 * "changed" (its burn-after-read setting moved, or it no longer holds the link), "encryption"
 * (the clip is under another key than the entry was sealed to, or none), "replayed" (the clip
 * holds the record of an entry sent under this request's `idempotencyKey`: another copy of it
 * committed first) or
 * "full" (it holds `maxEntries`, or the entry would take them past `maxBytes` as stored); and
 * its refusal ("addressBudgetSpent") as `Refused`.
 */
export type SendClipEntryResult =
  | { status: "ok"; seq: number; slug: string; announce_on: ChannelSubjectRow }
  | { status: "gone" | "changed" | "encryption" | "replayed" | "full" }
  | Refused;

/**
 * Sends `entry` into the clip by its write-only link `linkId`, as authorized against its
 * burn-after-read setting and that link (`send_clip_entry_as_authorized`), under the clip key
 * `keyId` it was sealed to (null: sent as written), moving no version and renewing nothing; keeps
 * the request `idempotencyKey` with the clip, and spends the entry's bytes from `budget`.
 */
export async function sendClipEntryAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  sent: {
    linkId: string;
    keyId: string | null;
    entry: string;
    maxEntries: number;
    maxBytes: number;
  },
  idempotencyKey: string | null,
  budget: AddressBudget,
): Promise<SendClipEntryResult> {
  const answer = await refusable(
    db.call("send_clip_entry_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: clip.burn_after_read,
      p_key_id: sent.keyId,
      p_link_id: sent.linkId,
      p_entry: sent.entry,
      p_max_entries: sent.maxEntries,
      p_max_bytes: sent.maxBytes,
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
      ...budgetArgs(budget),
    }),
  );
  if (answer.status === "refused") return answer;
  return answer.data as SendClipEntryResult;
}

/**
 * `drop_clip_entries_as_authorized`'s result: "ok" with how many entries the clip still holds and
 * the clip as it is (`announce_on`), whose channels its devices are on; "gone" (no clip, or
 * expired), "changed" (its burn-after-read setting or key moved) or
 * "entriesChanged" (another request took any of the entries named).
 */
export type DropClipEntriesResult =
  | { status: "ok"; pending_entries: number; announce_on: ChannelSubjectRow }
  | { status: "gone" | "changed" | "entriesChanged" };

/**
 * Drops the clip's entries `taken` names, unmerged, as authorized against its burn-after-read
 * setting and key (`drop_clip_entries_as_authorized`), moving no version.
 */
export async function dropClipEntriesAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  taken: TakenEntries,
): Promise<DropClipEntriesResult> {
  const data = await db.call("drop_clip_entries_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_through: taken.through,
    p_count: taken.count,
  });
  return data as DropClipEntriesResult;
}
