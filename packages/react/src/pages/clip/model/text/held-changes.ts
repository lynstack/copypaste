import * as Y from "yjs";
import { deletesOf, vectorOf, updateFromStored as updateOf, type DeleteSet } from "#/shared/crdt";

/** The highest count of each client's changes among `vectors`. */
function mergeVectors(vectors: readonly Map<number, number>[]): Map<number, number> {
  const merged = new Map<number, number>();
  for (const vector of vectors) {
    for (const [client, clock] of vector) {
      merged.set(client, Math.max(merged.get(client) ?? 0, clock));
    }
  }
  return merged;
}

/** Changes counted: each client's inserts, and the ranges deleted. */
export type Held = { vector: Map<number, number>; deletes: DeleteSet };

export const nothingHeld = (): Held => ({ vector: new Map(), deletes: Y.createDeleteSet() });

export const heldIn = (doc: Y.Doc): Held => ({ vector: vectorOf(doc), deletes: deletesOf(doc) });

export const mergeHeld = (all: readonly Held[]): Held => ({
  vector: mergeVectors(all.map((h) => h.vector)),
  deletes: Y.mergeDeleteSets(all.map((h) => h.deletes)),
});

/**
 * What stored updates hold, each counted no further than `held`, the doc's state vector once
 * they were merged: changes one holds that wait on others the doc lacks aren't the server's to
 * count. One that doesn't decode is left out, as `applyStored` leaves it out of the doc.
 */
export function storedHolds(stored: readonly Uint8Array[], held: Map<number, number>): Held[] {
  const holds: Held[] = [];
  for (const bytes of stored) {
    const update = updateOf(bytes);
    if (!update) continue;
    try {
      const vector = new Map<number, number>();
      for (const [client, clock] of Y.parseUpdateMetaV2(update).to) {
        vector.set(client, Math.min(clock, held.get(client) ?? 0));
      }
      holds.push({ vector, deletes: Y.decodeUpdateV2(update).ds });
    } catch {
      continue;
    }
  }
  return holds;
}
