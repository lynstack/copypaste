import * as Y from "yjs";

/**
 * First byte of a stored state or update: the Yjs encoding of the rest, so a later one can be
 * told apart.
 */
const FORMAT_UPDATE_V2 = 1;

/**
 * The whole doc as stored on the server, before any encryption, without the words deleted from
 * it: an undo history keeps them in the doc, and a state that left with them would leak them.
 * Words typed and deleted in one transaction a peer missed the start of stay in; the editor
 * never makes such a transaction.
 */
export function encodeState(doc: Y.Doc): Uint8Array<ArrayBuffer> {
  return withFormat(encodeCollected(doc));
}

/**
 * The changes `doc` holds beyond `vector` (an encoded state vector), with its deletes, as stored
 * on the server beside its state: like `encodeState`, without the words deleted from it.
 */
export function encodeChangesSince(doc: Y.Doc, vector: Uint8Array): Uint8Array<ArrayBuffer> {
  // Changes that wait on others the doc lacks are their author's to save, with what they wait on:
  // an update holding them would claim, by its clocks, the gap the server never got.
  const { store } = doc;
  const { pendingStructs, pendingDs } = store;
  store.pendingStructs = null;
  store.pendingDs = null;
  try {
    return withFormat(encodeCollected(doc, vector));
  } finally {
    store.pendingStructs = pendingStructs;
    store.pendingDs = pendingDs;
  }
}

/**
 * Whether either of two stored updates deletes words the other inserts: merged, those words are
 * gone from the text but still held, as content, by the update that inserted them.
 */
export function eitherDeletesOthersWords(a: Uint8Array, b: Uint8Array): boolean {
  const ua = updateFromStored(a);
  const ub = updateFromStored(b);
  if (!ua || !ub) return false;
  try {
    return deletesInserted(ua, ub) || deletesInserted(ub, ua);
  } catch {
    return false;
  }
}

/** Whether `deleter` deletes any change `inserter` inserts. */
function deletesInserted(deleter: Uint8Array, inserter: Uint8Array): boolean {
  const { ds } = Y.decodeUpdateV2(deleter);
  const { from, to } = Y.parseUpdateMetaV2(inserter);
  for (const [client, ranges] of ds.clients) {
    const start = from.get(client);
    const end = to.get(client);
    if (start === undefined || end === undefined) continue;
    if (ranges.some((d) => d.clock < end && start < d.clock + d.len)) return true;
  }
  return false;
}

/** The Yjs update a stored update (`encodeChangesSince`) holds; null for an unknown format. */
export function updateFromStored(stored: Uint8Array): Uint8Array | null {
  return stored[0] === FORMAT_UPDATE_V2 ? stored.subarray(1) : null;
}

function withFormat(update: Uint8Array): Uint8Array<ArrayBuffer> {
  const stored = new Uint8Array(update.length + 1);
  stored[0] = FORMAT_UPDATE_V2;
  stored.set(update, 1);
  return stored;
}

/**
 * `doc` encoded as if its deleted items were garbage-collected, ids kept and content gone, as a
 * gc'd copy would encode, at the cost of encoding `doc` itself; only what `vector` (encoded)
 * doesn't count, when given. The doc is left as it was.
 */
function encodeCollected(doc: Y.Doc, vector?: Uint8Array): Uint8Array {
  const kept: [Y.Item, Y.Item["content"]][] = [];
  for (const structs of doc.store.clients.values()) {
    for (const struct of structs) {
      if (
        struct instanceof Y.Item &&
        struct.deleted &&
        !(struct.content instanceof Y.ContentDeleted)
      ) {
        kept.push([struct, struct.content]);
        // What Yjs's own `Item.gc` does, undone below: the undo history still needs the content.
        struct.content = new Y.ContentDeleted(struct.length);
      }
    }
  }
  try {
    return Y.encodeStateAsUpdateV2(doc, vector);
  } finally {
    for (const [item, content] of kept) item.content = content;
  }
}

/**
 * Merges stored updates (`encodeChangesSince`) into `doc`, in order, as by `origin`. One of an
 * unknown format, or that doesn't decode, is left out: the next state that holds it brings it.
 */
export function applyStored(doc: Y.Doc, updates: readonly Uint8Array[], origin?: unknown) {
  for (const stored of updates) {
    const update = updateFromStored(stored);
    if (!update) continue;
    try {
      Y.applyUpdateV2(doc, update, origin);
    } catch {
      continue;
    }
  }
}
