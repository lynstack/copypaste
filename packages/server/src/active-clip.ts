import { isExpired } from "@copypaste/core/expiry";
import { type DbDriver } from "@copypaste/db/driver";
import {
  deleteExpiredClip,
  findAndRenewClip,
  findAndRenewWholeClip,
  findClipWithoutText,
  type FoundClip,
  type HeldClipVersion,
} from "@copypaste/db/queries";
import { type ClipWithFiles, type ClipWithoutText } from "@copypaste/db/rows";
import { refused } from "./http.ts";
import type { ServerDeps } from "./server-deps.ts";

type ExpiringClip = { id: string; expires_at: string };

/**
 * Deletes the clip `find` loads under the name once it has expired, so the name is free for a
 * new clip at once; answers what `find` loads otherwise. `clipOf` takes the clip from it.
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
    // Extended meanwhile, or already deleted: the database's answer stands.
    return find(db, slug);
  }
  return found;
}

const itself = <C extends ExpiringClip>(clip: C) => clip;

/**
 * Deletes the clip if it expired; otherwise renews it if kept while in use, and returns it whole,
 * text included (`findAndRenewWholeClip`). Null when the name is free.
 */
export function findAndRenewActiveClip(
  deps: ServerDeps,
  slug: string,
): Promise<ClipWithFiles | null> {
  return deletingExpired(deps, slug, findAndRenewWholeClip, itself);
}

/**
 * Deletes the clip if it expired; otherwise returns it without its text, for a request that
 * doesn't answer with the text, which may be megabytes. Never renews it. Null when the name is
 * free.
 */
export function findActiveClipWithoutText(
  deps: ServerDeps,
  slug: string,
): Promise<ClipWithoutText | null> {
  return deletingExpired(deps, slug, findClipWithoutText, itself);
}

/**
 * Deletes the clip if it expired; otherwise renews it as `findAndRenewActiveClip` does, and
 * returns its row alone, `held: true`, while it is still as `held`, or whole, `held: false`
 * (`findAndRenewClip`). Null when the name is free.
 */
export function findAndRenewActiveClipOrHeldRow(
  deps: ServerDeps,
  slug: string,
  held: HeldClipVersion,
): Promise<FoundClip | null> {
  const find = (db: DbDriver, name: string) => findAndRenewClip(db, name, held);
  return deletingExpired(deps, slug, find, (found) => found.clip);
}

/**
 * Deletes the clip if it expired, as `findActiveClipWithoutText` does, and returns it otherwise;
 * throws HttpError(404) instead of returning null.
 */
export async function requireActiveClipWithoutText(
  deps: ServerDeps,
  slug: string,
): Promise<ClipWithoutText> {
  const clip = await findActiveClipWithoutText(deps, slug);
  if (!clip) throw refused("notFound");
  return clip;
}
