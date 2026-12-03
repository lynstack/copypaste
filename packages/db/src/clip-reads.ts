import type { ClipCatchUpRow, ClipMetaRow, ClipWithFiles, ClipWithoutText } from "./clip-rows.ts";
import type { DbDriver } from "./db-driver.ts";

/** A clip as a device holds it: the one made at `createdAt`, at `version`. */
export type HeldClipVersion = { createdAt: string; version: number };

/** A clip found: only its row without text while it is as the caller holds it (`held`). */
export type FoundClip = { held: true; clip: ClipMetaRow } | { held: false; clip: ClipWithFiles };

/**
 * What a requester that reads a clip proves, which may keep an encrypted clip alive: the hashes
 * of the key proofs it sent (empty: none). A link's holder renews it by its link instead
 * (`findAndRenewClipByLink`).
 */
export type RenewedBy = { proofHashes: readonly string[] };

/**
 * Loads a clip, expired or not, and renews one kept while in use (`find_and_renew_clip`), for a
 * requester proving its key, if it has one (`renewedBy`).
 * Only its row without text while it is still the clip and version `held` names. Null if the
 * name is free.
 */
export async function findAndRenewClip(
  db: DbDriver,
  slug: string,
  renewedBy: RenewedBy,
  held?: HeldClipVersion,
): Promise<FoundClip | null> {
  const data = await db.call("find_and_renew_clip", {
    p_slug: slug,
    p_write_proof_hashes: [...renewedBy.proofHashes],
    ...(held ? { p_created_at: held.createdAt, p_version: held.version } : {}),
  });
  return (data as FoundClip | null) ?? null;
}

/** `findAndRenewClip` naming no version held, so the clip comes whole. Null if the name is free. */
export async function findAndRenewWholeClip(
  db: DbDriver,
  slug: string,
  renewedBy: RenewedBy,
): Promise<ClipWithFiles | null> {
  const found = await findAndRenewClip(db, slug, renewedBy);
  if (found?.held) throw new Error("find_and_renew_clip held a clip no version was named for");
  return found?.clip ?? null;
}

/**
 * Loads a clip without its text, expired or not, and never renews it (`find_clip_without_text`).
 * Null if the name is free.
 */
export async function findClipWithoutText(
  db: DbDriver,
  slug: string,
): Promise<ClipWithoutText | null> {
  const data = await db.call("find_clip_without_text", { p_slug: slug });
  return (data as ClipWithoutText | null) ?? null;
}

/** What a text save refused as behind catches up from (`find_clip_catch_up`); null if gone. */
export async function findClipCatchUp(
  db: DbDriver,
  clipId: string,
): Promise<ClipCatchUpRow | null> {
  const data = await db.call("find_clip_catch_up", { p_clip_id: clipId });
  return (data as ClipCatchUpRow | null) ?? null;
}
