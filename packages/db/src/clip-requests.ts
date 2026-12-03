import type { Json } from "./database.ts";
import type { DbDriver } from "./db-driver.ts";

/**
 * A request the API carried out, kept by the `Idempotency-Key` it was sent with: the clip it
 * changed, the version it moved it to (null: it deleted the clip), and what its response needs
 * beyond the clip as it is now (null for most).
 */
export type AppliedRequest = { clipId: string; version: number | null; answer: Json | null };

type AppliedRow = { clip_id: string; version: number | null; answer: Json | null };

/**
 * The request `key` named when the API carried it out, while its record lasts
 * (`find_applied_request`); null when none did, or its record expired. Read it after the clip: a
 * change and its record commit together.
 */
export async function findAppliedRequest(
  db: DbDriver,
  key: string,
): Promise<AppliedRequest | null> {
  const row = (await db.call("find_applied_request", { p_key: key })) as AppliedRow | null;
  return row && { clipId: row.clip_id, version: row.version, answer: row.answer };
}
