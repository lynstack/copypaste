import { type ReadBudget, readBudgetArgs } from "./address-budget.ts";
import type { ClipCatchUpRow, ClipMetaRow, WholeClip, ClipWithoutText } from "./clip-rows.ts";
import type { DbDriver } from "./db-driver.ts";
import { readOrRefused } from "./refusable.ts";

/** A clip as a device holds it: the one made at `createdAt`, at `version`. */
export type HeldClipVersion = { createdAt: string; version: number };

/** A clip found: only its row without text while it is as the caller holds it (`held`). */
export type FoundClip = { held: true; clip: ClipMetaRow } | { held: false; clip: WholeClip };

/**
 * What a requester that reads a clip proves, which may keep an encrypted clip alive: the hashes
 * of the key proofs it sent (empty: none). A link's holder renews it by its link instead
 * (`findAndRenewClipByLink`).
 */
export type RenewedBy = { proofHashes: readonly string[] };

/**
 * Loads a clip, expired or not, and renews one kept while in use (`find_and_renew_clip`), for a
 * requester proving its key, if it has one (`renewedBy`). Only its row without text while it is
 * still the clip and version `held` names; whole else. Null if the name is free. What it loads is
 * spent from `reads` first: throws `ReadRefused` past it.
 */
export async function findAndRenewClip(
  db: DbDriver,
  slug: string,
  renewedBy: RenewedBy,
  reads: ReadBudget,
  held?: HeldClipVersion,
): Promise<FoundClip | null> {
  const data = await readOrRefused(
    db.call("find_and_renew_clip", {
      p_slug: slug,
      p_write_proof_hashes: [...renewedBy.proofHashes],
      ...(held ? { p_created_at: held.createdAt, p_version: held.version } : {}),
      ...readBudgetArgs(reads),
    }),
  );
  return (data as FoundClip | null) ?? null;
}

/** `findAndRenewClip` naming no version held, so the clip comes whole. Null if the name is free. */
export async function findAndRenewWholeClip(
  db: DbDriver,
  slug: string,
  renewedBy: RenewedBy,
  reads: ReadBudget,
): Promise<WholeClip | null> {
  const found = await findAndRenewClip(db, slug, renewedBy, reads);
  if (found?.held) throw new Error("find_and_renew_clip held a clip no version was named for");
  return found?.clip ?? null;
}

/**
 * Loads a clip without its text, expired or not, and never renews it (`find_clip_without_text`).
 * Null if the name is free. What it loads is spent from `reads` first: throws
 * `ReadRefused` past four times its address's day.
 */
export async function findClipWithoutText(
  db: DbDriver,
  slug: string,
  reads: ReadBudget,
): Promise<ClipWithoutText | null> {
  const data = await readOrRefused(
    db.call("find_clip_without_text", { p_slug: slug, ...readBudgetArgs(reads) }),
  );
  return (data as ClipWithoutText | null) ?? null;
}

/**
 * What a text save refused as behind catches up from (`find_clip_catch_up`), spent from `reads`
 * first; null if gone. Throws `ReadRefused` past `reads`.
 */
export async function findClipCatchUp(
  db: DbDriver,
  clipId: string,
  reads: ReadBudget,
): Promise<ClipCatchUpRow | null> {
  const data = await readOrRefused(
    db.call("find_clip_catch_up", { p_clip_id: clipId, ...readBudgetArgs(reads) }),
  );
  return (data as ClipCatchUpRow | null) ?? null;
}
