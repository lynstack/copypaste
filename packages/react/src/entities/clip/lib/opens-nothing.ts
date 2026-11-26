import type { StoredKey } from "#/shared/crypto";

/**
 * A load of a clip asked for at `requestedAt` (epoch ms), and what it found under the name: a
 * clip under `salt` (null: plain), or null for none.
 */
export type ClipLoadSeen = { found: { salt: string | null } | null; requestedAt: number };

/**
 * Whether `kept` opens nothing once `load` found a clip under another salt, or none though the
 * key was kept for a clip made (whichever: only whether it names one decides). One kept since the
 * load was asked for may open a clip newer than it saw, and one kept before its clip was made may
 * open the clip about to be.
 */
export function opensNothing(
  kept: Pick<StoredKey, "salt" | "createdAt" | "keptAt">,
  { found, requestedAt }: ClipLoadSeen,
): boolean {
  if (kept.keptAt >= requestedAt) return false;
  return found ? kept.salt !== found.salt : kept.createdAt !== null;
}
