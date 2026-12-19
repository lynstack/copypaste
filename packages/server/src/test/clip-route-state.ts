import { isExpired } from "@copypaste/core/expiry";
import { uploadPathOf } from "@copypaste/core/files";
import {
  keptWhileUsedRenewBelowMinutes,
  UPLOAD_LANDS_WITHIN_SECONDS,
  type AddressBudgets,
} from "@copypaste/core/limits";
import type {
  AddressBudget,
  WholeSaveBudget,
  AppendResult,
  AppliedRequest,
  RegisterFileResult,
} from "@copypaste/db/queries";
import type { ClipFileRow, WholeClip } from "@copypaste/db/rows";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { clipRow } from "./clip-fixtures.ts";

/** A write made as authorized: the clip's `burn_after_read` it was authorized against. */
type AuthorizedWrite = {
  write:
    | "delete"
    | "registerFile"
    | "beginFileCopy"
    | "confirmFile"
    | "removeFile"
    | "removePendingFile"
    | "addKeySlot"
    | "rekey"
    | "addLink"
    | "removeLink"
    | "sendEntry"
    | "dropEntries";
  burn: boolean;
  key?: string | null;
  keyId?: string | null;
};

/**
 * What the doubles of lookups, ownership, the database, storage and announcements in
 * ./clip-route-world.ts see and record, so a clip route's own rules are under test. `resetWorld`
 * before each test.
 */
export const world = {
  /** The clip the name holds, as the database has it: every write below reads and changes it. */
  current: clipRow() as WholeClip | null,
  owner: false,
  /** Runs once at the start of the next write, as a request that slipped in after the route's
   * read; it may set itself again. `writeConcurrently` is the usual one. */
  beforeWrite: null as (() => void) | null,
  /** Conditional loads made, each naming the clip its request holds. */
  heldLookups: 0,
  /** Loads of the clip whole, its text included, rather than without it. */
  wholeReads: 0,
  /** The proof hashes each load that renews the clip was made with (empty: none), in order. */
  renewedFor: [] as (readonly string[])[],
  /** The read-only link each load that renews the clip held, when it held one, in order. */
  renewedByLinks: [] as string[],
  /** What happens to the clip right before a refused save reads what its device lacks. */
  beforeCatchUp: null as (() => void) | null,
  /** What happens to the clip right after a conditional load (another request changing it). */
  afterHeldLookup: null as (() => void) | null,
  /** Each insert tried, committed or not: one commits only while the name holds no clip. */
  inserts: [] as unknown[],
  /** Each update tried, committed or not, with the version it would move the clip to. */
  updates: [] as unknown[],
  /** The `eq` filters of each update, in order. */
  updateFilters: [] as Record<string, unknown>[],
  /** What each append the lock lets through returns, in order; then "ok" at the next version. */
  appendResults: [] as AppendResult[],
  appends: [] as { clip: { id: string; burn_after_read: boolean }; append: object }[],
  /** Each burn tried: the clip, when its files go, and its `Idempotency-Key`. */
  burns: [] as {
    clipId: string;
    expectKeyId: string | null;
    deleteAfter: Date;
    key: string | null;
  }[],
  /** A confirmation whose response is lost once it commits: its double throws after the write. */
  confirmAnswerLost: false,
  /** Each write made as authorized, in order, carried out or not. */
  authorized: [] as AuthorizedWrite[],
  /** What each registration the lock lets through returns, in order; then "ok". */
  registerResults: [] as RegisterFileResult[],
  /** Objects queued for deletion (`storage_gc`), when each is due: by a registration or cleanup. */
  queuedObjects: new Map<string, Date>(),
  /** What the database reports it takes, in bytes: a tenth of the test site's limit. */
  databaseBytes: 100_000,
  /** What the database counts the site's files as taking in the store (`file_storage_bytes`). */
  fileStorageBytes: 4_000,
  /** How many times the files' size was asked of the database. */
  fileStorageAsked: 0,
  /** What the host holds each address to (`ServerDeps.addressBudgets`); null: it reads none. */
  addressBudgets: null as AddressBudgets | null,
  /** What each address spent today of each kind, in bytes, by `spentKey` (`address_budgets`). */
  spent: new Map<string, number>(),
  /** Queued objects another write holds, which claiming and forgetting pass over. */
  heldObjects: new Set<string>(),
  /** Queued objects a write holds after the cleanup claimed them, before it forgets them. */
  heldAtForget: new Set<string>(),
  /** Queued objects a cleanup claimed to delete from storage. */
  claimedObjects: new Set<string>(),
  /** The limit of each claim of due objects, in order. */
  claims: [] as number[],
  /** The clip of each deletion tried on finding it expired (`delete_expired_clip`), in order. */
  expiredDeletes: [] as string[],
  /** The size storage reports of any object; null: none is stored. */
  storedSize: 5 as number | null,
  /** The sizes storage reports next, in order, then `storedSize`: a link writing in between. */
  nextSizes: [] as (number | null)[],
  /** Storage paths whose download link fails to sign. */
  unsignable: new Set<string>(),
  uploadLinks: [] as { key: string; size: number; seconds: number }[],
  downloadLinks: [] as { key: string; seconds: number }[],
  /** Each object whose size storage was asked, in order. */
  sizesAsked: [] as string[],
  /** Each copy inside the store, in order. */
  copiedObjects: [] as { from: string; to: string }[],
  /** Storage paths the store fails to copy from. */
  uncopyable: new Set<string>(),
  /** Whether the host runs a file store: `ServerDeps.storage` gives none while false. */
  hasFileStore: true,
  /** Whether the store is reachable: a size asked throws while false. */
  storeReachable: true,
  /** Whether the database is reachable: a carried-out request looked up throws while false. */
  databaseReachable: true,
  /** Each deletion of objects, and how many authorized writes were made by then. */
  deletedObjects: [] as { keys: string[]; afterAuthorized: number }[],
  /** Storage paths the store fails to delete. */
  undeletable: new Set<string>(),
  announced: [] as unknown[],
  /** The requests carried out before, by their `Idempotency-Key`. */
  applied: new Map<string, AppliedRequest>(),
  /** The id of each link the doubles hold, by its token's hash: those given, and a test's own. */
  linkTokens: new Map<string, string>(),
  /** Each link's read slot, by its id, as `clip_links.read_slot` holds it. */
  readSlots: new Map<string, string>(),
  /** The entries the clip holds unmerged, oldest first (`clip_entries`). */
  entries: [] as { seq: number; key_id: string | null; entry: string }[],
  /** The seq the last entry sent took: every entry's is its own, as an identity column's. */
  entrySeq: 0,
  /** An encrypted clip's entry private key as stored, wrapped (`entry_private_key`). */
  entryPrivateKey: SAVE_CASE.entryKey.wrappedPrivateKey as string,
  /** Each write-only link's code of the entry public key, by its id (`entry_key_mac`). */
  entryKeyMacs: new Map<string, string>(),
  /** What each lookup of a carried-out request returns, in order, before `applied` does. */
  appliedLookups: [] as (AppliedRequest | null)[],
  /**
   * The channels each of `announced` went to, in order: the clip's id and burn, and whether its
   * notices go too (`encrypted`), or null.
   */
  announcedTo: [] as {
    slug: string;
    clip: { id: string; burn: boolean; encrypted: boolean; readLinks?: string[] } | null;
  }[],
};

export function resetWorld() {
  world.heldObjects.clear();
  world.linkTokens.clear();
  world.readSlots.clear();
  world.entryKeyMacs.clear();
  world.entries = [];
  world.entrySeq = 0;
  world.claimedObjects.clear();
  world.heldAtForget.clear();
  world.beforeCatchUp = null;
  world.databaseBytes = 100_000;
  world.fileStorageBytes = 4_000;
  world.fileStorageAsked = 0;
  world.addressBudgets = null;
  world.spent.clear();
  world.current = clipRow();
  world.owner = false;
  world.beforeWrite = null;
  world.heldLookups = 0;
  world.wholeReads = 0;
  world.renewedFor = [];
  world.renewedByLinks = [];
  world.afterHeldLookup = null;
  world.updates.length = 0;
  world.updateFilters.length = 0;
  world.inserts.length = 0;
  world.queuedObjects.clear();
  world.claims.length = 0;
  world.expiredDeletes.length = 0;
  world.burns.length = 0;
  world.authorized.length = 0;
  world.registerResults = [];
  world.storedSize = 5;
  world.nextSizes = [];
  world.confirmAnswerLost = false;
  world.unsignable.clear();
  world.uploadLinks.length = 0;
  world.downloadLinks.length = 0;
  world.copiedObjects.length = 0;
  world.sizesAsked.length = 0;
  world.uncopyable.clear();
  world.hasFileStore = true;
  world.storeReachable = true;
  world.databaseReachable = true;
  world.deletedObjects.length = 0;
  world.undeletable.clear();
  world.announced.length = 0;
  world.announcedTo.length = 0;
  world.applied.clear();
  world.appliedLookups = [];
  world.appendResults = [];
  world.appends.length = 0;
}

/** What an address spends of, as `address_budgets.kind` names it. */
type SpentKind = "files" | "clips" | "rewrites";

/** The key of what `address` spent of `kind` in `world.spent`. */
export const spentKey = (kind: SpentKind, address: string) => `${kind} ${address}`;

/** The refusal `spend_address_budget` raises, as `refusable` returns it. */
const BUDGET_SPENT = {
  status: "refused",
  reason: "This address has stored as much as it may today",
  code: "addressBudgetSpent",
} as const;

/**
 * Like `spend_address_budget`: spends `amount` bytes of `kind` from `budget`'s address, nothing
 * for no budget, no limit (a null `dailyBytes`) or an amount of zero or less; past the budget's
 * day it spends nothing and returns the refusal, for its write to return before it changes
 * anything. Addresses are kept as they are sent: which share a budget (`address_budget_subject`)
 * is the SQL tests'.
 */
export function spend(budget: AddressBudget, kind: SpentKind, amount: number) {
  if (budget === null || budget.dailyBytes === null || amount <= 0) return null;
  const key = spentKey(kind, budget.address);
  const total = (world.spent.get(key) ?? 0) + amount;
  if (total > budget.dailyBytes) return BUDGET_SPENT;
  world.spent.set(key, total);
  return null;
}

/** A text's bytes as the database stores it (`octet_length`); none for null. */
export const storedBytes = (text: string | null | undefined) => Buffer.byteLength(text ?? "");

/** A change of a clip as far as its text goes: the columns it names, and the updates it folds. */
type TextChange = {
  content?: string;
  crdt_state?: string | null;
  crdt_snapshot?: string | null;
  snapshot_version?: number;
};
const TEXT_COLUMNS = ["content", "crdt_state", "crdt_snapshot"] as const;

/**
 * Like `clip_change_growth`: what `change` adds to what `row` stores, in bytes: each text column
 * it names over the stored one, less the updates it folds (those up to its `snapshot_version`).
 */
function changeGrowth(row: WholeClip, change: TextChange): number {
  const added = TEXT_COLUMNS.filter((column) => column in change).reduce(
    (sum, column) => sum + storedBytes(change[column]) - storedBytes(row[column]),
    0,
  );
  const through = change.snapshot_version;
  const folded = row.clip_updates
    .filter((u) => through !== undefined && u.seq <= through)
    .reduce((sum, u) => sum + storedBytes(u.crdt_update), 0);
  return added - folded;
}

/**
 * Like what `update_clip_at_version` spends before it writes `change` over `row`: what it adds to
 * the clip, then what it writes of its text (`clip_change_written`), both or neither.
 */
export function spendOnWholeSave(budget: WholeSaveBudget, row: WholeClip, change: TextChange) {
  const spentBefore = new Map(world.spent);
  const rewrites = budget && { address: budget.address, dailyBytes: budget.dailyRewriteBytes };
  const written = TEXT_COLUMNS.reduce((sum, column) => sum + storedBytes(change[column]), 0);
  const refusal =
    spend(budget, "clips", changeGrowth(row, change)) ?? spend(rewrites, "rewrites", written);
  if (refusal) world.spent = spentBefore;
  return refusal;
}

/**
 * Another request's write to the clip, which moves its version on like every write, and drops its
 * links as the database does (`moveOn`).
 */
export function writeConcurrently(patch: Partial<WholeClip>) {
  const { current } = world;
  if (!current) throw new Error("No clip to write to");
  moveOn(current, patch);
}

/**
 * When a pending upload's object is deleted, as `register_clip_file_as_authorized` queues it: once
 * an upload begun by its deadline can no longer complete.
 */
export const uploadObjectDue = (file: Pick<ClipFileRow, "confirm_by">) =>
  new Date(Date.parse(file.confirm_by) + UPLOAD_LANDS_WITHIN_SECONDS * 1000);

/** Queues a pending upload's object as its registration queues it (`uploadObjectDue`). */
export function queueAsRegistered(file: ClipFileRow) {
  world.queuedObjects.set(uploadPathOf(file.storage_path), uploadObjectDue(file));
}

export function runBeforeWrite() {
  const hook = world.beforeWrite;
  world.beforeWrite = null;
  hook?.();
}

/**
 * The clip as a write made as authorized finds it under its lock, as the `*_as_authorized` SQL
 * functions do: gone (no clip, or expired: `lock_live_clip`), or moved off the `burn_after_read`
 * the write was authorized against.
 */
export function locked(clip: {
  id: string;
  burn_after_read: boolean;
}): WholeClip | "gone" | "changed" {
  const { current } = world;
  if (current?.id !== clip.id || isExpired(current.expires_at)) return "gone";
  return current.burn_after_read === clip.burn_after_read ? current : "changed";
}

/**
 * The clip as a write made only under the key it was authorized under finds it under its lock
 * (`delete_clip_as_authorized` and the file writes that take `p_key_id`): as `locked` does, and
 * "changed" once its key is no longer `clip`'s.
 */
export function lockedUnderKey(clip: {
  id: string;
  burn_after_read: boolean;
  key_id: string | null;
}): WholeClip | "gone" | "changed" {
  const row = locked(clip);
  if (typeof row === "string") return row;
  return row.key_id === clip.key_id ? row : "changed";
}

/**
 * Deletes the clip, as `delete_clip` does: its confirmed files' objects queued for `deleteAfter`
 * (now by default), unless one is due later already (`queue_removed_file_object`, then the
 * function's own `greatest`; a pending one's upload stays queued).
 */
export function deleteClip(clip: WholeClip, deleteAfter = new Date()) {
  for (const f of clip.clip_files.filter((file) => file.uploaded)) {
    const queued = world.queuedObjects.get(f.storage_path);
    world.queuedObjects.set(f.storage_path, queued && queued > deleteAfter ? queued : deleteAfter);
  }
  world.current = null;
}

/**
 * Moves the clip's version on, as a write that changes what a reader sees does, dropping its links
 * once it turns burn-after-read or its key changes, as the `clips_drop_links` trigger does.
 */
export function moveOn(clip: WholeClip, patch: Partial<ClipChanged> = {}): WholeClip {
  const moved = { ...clip, ...patch, version: clip.version + 1 };
  const dropsLinks =
    moved.key_id !== clip.key_id || (moved.burn_after_read && !clip.burn_after_read);
  world.current = keepWhileUsed(dropsLinks ? { ...moved, clip_links: [] } : moved, clip);
  return world.current;
}

/**
 * A clip as a write leaves it, before the `keep_while_used` trigger: an expiry of null asks, with
 * its `kept_days`.
 */
export type ClipChanged = Omit<WholeClip, "expires_at"> & { expires_at: string | null };

/**
 * Like the `keep_while_used` trigger: an expiry of null keeps the clip while in use for its
 * `kept_days`, the window from now (refused without them); a write that moves the version
 * (`before`: the clip it moved from) renews a clip kept so by its own days once less than its
 * renewal's threshold is left (`kept_while_used_is_due`), and one that sets another expiry ends
 * keeping it so. Both run `@copypaste/protocol/cases`.
 */
export function keepWhileUsed(clip: ClipChanged, before?: WholeClip): WholeClip {
  const window = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();
  const { expires_at, kept_days } = clip;
  if (expires_at === null) {
    if (kept_days === null) throw new Error("A clip kept while in use needs its kept_days");
    return { ...clip, kept_while_used: true, expires_at: window(kept_days) };
  }
  if (!before || clip.version === before.version) return { ...clip, expires_at };
  if (expires_at !== before.expires_at) {
    return { ...clip, kept_while_used: false, kept_days: null, expires_at };
  }
  if (!clip.kept_while_used || kept_days === null) return { ...clip, expires_at };
  const renewBelowMs = keptWhileUsedRenewBelowMinutes(kept_days) * MINUTE_MS;
  const due = new Date(expires_at).getTime() < Date.now() + renewBelowMs;
  return { ...clip, expires_at: due ? window(kept_days) : expires_at };
}

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
