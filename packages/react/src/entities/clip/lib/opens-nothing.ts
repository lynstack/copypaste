/**
 * A load of a clip asked for at `requestedAt` (epoch ms), and what it found under the name: a
 * clip whose key opens through the slots salted `salts` (none: unencrypted), or null for no clip.
 */
export type ClipLoadSeen = { found: { salts: readonly string[] } | null; requestedAt: number };

/**
 * A slot's key kept (by this tab or device): the salt of the slot it opens, the clip it was kept
 * for (`createdAt`, null when none was made yet) and when (`keptAt`, epoch ms).
 */
export type KeptSlotKey = { salt: string; createdAt: string | null; keptAt: number };

/**
 * Whether `kept` opens nothing once `load` found a clip with no slot of its salt (an unencrypted
 * clip, one whose slot was removed or whose passphrase changed), or none though the key was kept
 * for a clip made (whichever: only whether it names one decides). One kept since the load was asked
 * for may open a clip newer than it saw, and one kept before its clip was made may open the clip
 * about to be. A slot kept through a new key of the clip still opens it.
 */
export function opensNothing(kept: KeptSlotKey, { found, requestedAt }: ClipLoadSeen): boolean {
  if (kept.keptAt >= requestedAt) return false;
  return found ? !found.salts.includes(kept.salt) : kept.createdAt !== null;
}

/** What a load of `clip` asked for at `requestedAt` saw (`ClipLoadSeen`); null: no clip. */
export function loadSeen(
  clip: { encrypted: boolean; keySlots?: readonly { salt: string }[] } | null,
  requestedAt: number,
): ClipLoadSeen {
  const salts = clip?.encrypted ? (clip.keySlots ?? []).map((slot) => slot.salt) : [];
  return { found: clip && { salts }, requestedAt };
}
