import * as Y from "yjs";

/** The count of changes `doc` holds from each client: its state vector, decoded. */
export function vectorOf(doc: Y.Doc): Map<number, number> {
  return Y.decodeStateVector(Y.encodeStateVector(doc));
}

/** Whether `doc` holds every change `vector` (a state vector) counts. */
export function holdsAll(doc: Y.Doc, vector: Map<number, number>): boolean {
  const own = vectorOf(doc);
  for (const [client, clock] of vector) {
    if ((own.get(client) ?? 0) < clock) return false;
  }
  return true;
}

/** The ranges of changes a doc holds as deleted, by client: a Yjs delete set. */
export type DeleteSet = Y.Snapshot["ds"];

/**
 * Whether every range `deletes` counts is deleted in `held` too; only of the changes `within` (a
 * state vector) counts, when given.
 */
export function holdsDeletes(
  held: DeleteSet,
  deletes: DeleteSet,
  within?: Map<number, number>,
): boolean {
  for (const [client, ranges] of deletes.clients) {
    const heldRanges = [...(held.clients.get(client) ?? [])].sort((x, y) => x.clock - y.clock);
    const limit = within ? (within.get(client) ?? 0) : Infinity;
    for (const d of ranges) {
      const end = Math.min(d.clock + d.len, limit);
      // Ranges held side by side cover a range together.
      let covered = d.clock;
      for (const h of heldRanges) {
        if (h.clock <= covered && covered < h.clock + h.len) covered = h.clock + h.len;
      }
      if (covered < end) return false;
    }
  }
  return true;
}

/** What `doc` holds as deleted. */
export function deletesOf(doc: Y.Doc): DeleteSet {
  return Y.createDeleteSetFromStructStore(doc.store);
}

/**
 * Whether `doc` holds everything `snapshot` (of another doc) holds: every insert it counts and
 * every delete. A state vector alone counts inserts only, so a missed delete would pass it.
 */
export function holdsSnapshot(doc: Y.Doc, snapshot: Y.Snapshot): boolean {
  return holdsAll(doc, snapshot.sv) && holdsDeletes(deletesOf(doc), snapshot.ds);
}

/** Whether `doc` holds changes of its own client that `vector` doesn't count. */
export function hasOwnChangesBeyond(doc: Y.Doc, vector: Map<number, number>): boolean {
  return (vectorOf(doc).get(doc.clientID) ?? 0) > (vector.get(doc.clientID) ?? 0);
}
