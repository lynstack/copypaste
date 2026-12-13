import { isExpired } from "@copypaste/core/expiry";
import { type DbDriver } from "@copypaste/db/driver";
import {
  deleteExpiredClip,
  findAndRenewClip,
  findAndRenewWholeClip,
  findClipWithoutText,
  type FoundClip,
  type HeldClipVersion,
  type RenewedBy,
} from "@copypaste/db/queries";
import { type WholeClip, type ClipWithoutText } from "@copypaste/db/rows";
import { readBudgetOf } from "./address-budget.ts";
import { refused } from "./http.ts";
import type { ServerDeps } from "./server-deps.ts";

type ExpiringClip = { id: string; expires_at: string };

/**
 * Deletes the clip `find` loads under the name once it has expired, so the name is free for a
 * new clip at once; returns what `find` loads otherwise. `clipOf` takes the clip from it.
 */
async function deletingExpired<F>(
  deps: ServerDeps,
  slug: string,
  find: (db: DbDriver, slug: string) => Promise<F | null>,
  clipOf: (found: F) => ExpiringClip,
): Promise<F | null> {
  const db = deps.db();
  const found = await find(db, slug);
  if (!found) return null;
  const clip = clipOf(found);
  if (isExpired(clip.expires_at)) {
    if (await deleteExpiredClip(db, clip.id)) return null;
    // Extended meanwhile, or already deleted: the database's result stands.
    return find(db, slug);
  }
  return found;
}

const itself = <C extends ExpiringClip>(clip: C) => clip;

/**
 * Deletes the clip if it expired; otherwise renews it if kept while in use, for a request proving
 * its key if it has one (`renewedBy.proofHashes`, `sentKeyProofHashes`), and returns it whole,
 * text included (`findAndRenewWholeClip`). Null when the name is free. Spends what it returns from
 * the request's day of reads (`readBudgetOf`), throwing `ReadRefused` past it.
 */
export function findAndRenewActiveClip(
  deps: ServerDeps,
  req: Request,
  slug: string,
  renewedBy: RenewedBy,
): Promise<WholeClip | null> {
  const find = (db: DbDriver, name: string) =>
    findAndRenewWholeClip(db, name, renewedBy, readBudgetOf(deps, req));
  return deletingExpired(deps, slug, find, itself);
}

/**
 * Deletes the clip if it expired; otherwise returns it without its text, for a request whose
 * response doesn't carry the text, which may be megabytes. Never renews it. Null when the name is
 * free. Spends what it returns from the request's day of reads (`readBudgetOf`), as a row without
 * text, throwing `ReadRefused` past it.
 */
export function findActiveClipWithoutText(
  deps: ServerDeps,
  req: Request,
  slug: string,
): Promise<ClipWithoutText | null> {
  const find = (db: DbDriver, name: string) =>
    findClipWithoutText(db, name, readBudgetOf(deps, req));
  return deletingExpired(deps, slug, find, itself);
}

/**
 * Deletes the clip if it expired; otherwise renews it as `findAndRenewActiveClip` does, and
 * returns its row alone, `held: true`, while it is still as `held`, or whole, `held: false`
 * (`findAndRenewClip`). Null when the name is free. Spends what it returns from the request's day
 * of reads (`readBudgetOf`), throwing `ReadRefused` past it.
 */
export function findAndRenewActiveClipOrHeldRow(
  deps: ServerDeps,
  req: Request,
  slug: string,
  held: HeldClipVersion,
  renewedBy: RenewedBy,
): Promise<FoundClip | null> {
  const find = (db: DbDriver, name: string) =>
    findAndRenewClip(db, name, renewedBy, readBudgetOf(deps, req), held);
  return deletingExpired(deps, slug, find, (found) => found.clip);
}

/**
 * Deletes the clip if it expired, as `findActiveClipWithoutText` does, and returns it otherwise,
 * spending from the day of reads as it does; throws HttpError(404) instead of returning null.
 */
export async function requireActiveClipWithoutText(
  deps: ServerDeps,
  req: Request,
  slug: string,
): Promise<ClipWithoutText> {
  const clip = await findActiveClipWithoutText(deps, req, slug);
  if (!clip) throw refused("notFound");
  return clip;
}
