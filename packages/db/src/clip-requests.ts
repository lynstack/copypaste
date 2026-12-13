import { type ReadBudget, readBudgetArgs } from "./address-budget.ts";
import type { Json } from "./database.ts";
import type { DbDriver } from "./db-driver.ts";
import { readOrRefused } from "./refusable.ts";

/**
 * The kind of write a request the API carried out was, as `clip_requests.kind` keeps it: the SQL
 * function that recorded it, and for the three writes `update_clip_at_version` carries out (a
 * save, a change of the expiry, a rekey), which of them. A retry is answered from a record of its
 * own route's kinds alone.
 * `versioned` says whether its record holds the clip's version once it committed (the same
 * version for an entry sent, which moves none); a kind that isn't records null, which doesn't
 * say the clip is gone. `clip_requests` refuses a record that isn't so
 * (`clip_requests_version_by_kind`).
 */
export const APPLIED_REQUEST_KINDS = {
  create: { versioned: true },
  save: { versioned: true },
  change_expiry: { versioned: true },
  rekey: { versioned: true },
  add_key_slot: { versioned: true },
  delete: { versioned: false },
  reveal: { versioned: false },
  add_link: { versioned: true },
  send_entry: { versioned: true },
  register_file: { versioned: false },
} as const satisfies Record<string, { versioned: boolean }>;
export type AppliedRequestKind = keyof typeof APPLIED_REQUEST_KINDS;

/**
 * The request a change the API sends through `update_clip_at_version` is kept as: its
 * `Idempotency-Key`, and which of the function's writes it is (a rekey is the database's own).
 */
export type UpdateRequest = { key: string; kind: "save" | "change_expiry" };

/**
 * A request the API carried out, kept by the `Idempotency-Key` it was sent with: the clip it
 * changed, the kind of write it was, the clip's version once it committed (null for a kind that
 * records none, `APPLIED_REQUEST_KINDS`), and what its response needs beyond the clip as it is
 * now (null for most).
 */
export type AppliedRequest = {
  clipId: string;
  kind: AppliedRequestKind;
  version: number | null;
  answer: Json | null;
};

/** A record as `find_and_count_applied_request` returns it, and as `clip_requests` keeps it. */
export type AppliedRow = {
  clip_id: string;
  kind: AppliedRequestKind;
  version: number | null;
  answer: Json | null;
};

/**
 * The request `key` named when the API carried it out, while its record lasts, counting a read of
 * a reveal's record as a replay (`find_and_count_applied_request`); null when none did, or its
 * record expired. Read it after the clip: a change and its record commit together. A reveal's
 * record holds the clip it burned, spent from `reads`: throws `ReadRefused` past it from the
 * fourth time it is read. With `reads` null, nothing is counted or spent.
 */
export async function findAndCountAppliedRequest(
  db: DbDriver,
  key: string,
  reads: ReadBudget,
): Promise<AppliedRequest | null> {
  const row = (await readOrRefused(
    db.call("find_and_count_applied_request", { p_key: key, ...readBudgetArgs(reads) }),
  )) as AppliedRow | null;
  return row && { clipId: row.clip_id, kind: row.kind, version: row.version, answer: row.answer };
}
