import { unstorableAt } from "@copypaste/core/text-size";
import * as Y from "yjs";
import { applyStored, updateFromStored } from "./stored-format.ts";
import { changeBetween } from "./text-change.ts";

// The subpath's whole group: what a doc holds of another's, and the stored format.
export {
  deletesOf,
  hasOwnChangesBeyond,
  holdsAll,
  holdsDeletes,
  holdsSnapshot,
  vectorOf,
  type DeleteSet,
} from "./coverage.ts";
export {
  applyStored,
  eitherDeletesOthersWords,
  encodeChangesSince,
  encodeState,
  updateFromStored,
} from "./stored-format.ts";

/** Name of the `Y.Text` that holds a clip's text. */
export const TEXT = "text";

/** Name of the `Y.Map` that names the seed a doc grew from: its `root`. */
const META = "meta";
const ROOT = "root";

export function textOf(doc: Y.Doc): Y.Text {
  return doc.getText(TEXT);
}

/**
 * The seed `doc` grew from, by its client id; undefined for a doc never seeded. Two docs merge
 * correctly only if they share it: docs grown from different seeds would hold the text twice.
 */
export function rootOf(doc: Y.Doc): number | undefined {
  const root = doc.getMap(META).get(ROOT);
  return typeof root === "number" ? root : undefined;
}

/** Turns the doc's text into `value` as the one change between them, by `origin`. */
export function replaceText(doc: Y.Doc, value: string, origin: unknown) {
  const text = textOf(doc);
  const { from, to, insert } = changeBetween(text.toString(), value);
  if (from === to && !insert) return;
  doc.transact(() => {
    if (to > from) text.delete(from, to - from);
    if (insert) text.insert(from, insert);
  }, origin);
}

/**
 * Removes from the doc's text each character no clip can store (`unstorableAt`: a NUL, half a
 * surrogate pair), as one change by `origin` every device merges: a deletion, which two devices
 * making it at once merge into one, as no inserted mark would. Returns how many it removed: 0,
 * changing nothing, for most. A NUL is what reaches a doc from elsewhere: Yjs's encoding replaces
 * half a pair on its own.
 */
export function removeUnstorable(doc: Y.Doc, origin: unknown): number {
  const text = textOf(doc);
  const at = unstorableAt(text.toString());
  if (at.length === 0) return 0;
  doc.transact(() => {
    // Last first: each deletion leaves the positions before it where they were.
    for (const index of at.toReversed()) text.delete(index, 1);
  }, origin);
  return at.length;
}

/**
 * The client id a seed from `stored` writes as: its 32-bit FNV-1a hash, over UTF-16 code units.
 * Not a secret, only the same on every device and different for different content.
 */
export function seedClientId(stored: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < stored.length; i++) {
    hash ^= stored.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * A new doc holding `text`, made the same way on every device that seeds from the same stored
 * content, byte for byte, so their later edits merge. `stored` is the clip's content as the
 * server holds it (ciphertext when encrypted; "" before the clip exists), so the seed's id
 * reveals nothing more. The doc's root is that id.
 */
export function seedDoc(text: string, stored: string): Y.Doc {
  const seeder = new Y.Doc();
  seeder.clientID = seedClientId(stored);
  seeder.transact(() => {
    textOf(seeder).insert(0, text);
    seeder.getMap(META).set(ROOT, seeder.clientID);
  });
  const doc = new Y.Doc();
  Y.applyUpdateV2(doc, Y.encodeStateAsUpdateV2(seeder));
  seeder.destroy();
  return doc;
}

/**
 * The doc a stored state holds, only if its text is `text`, the clip's content (decrypted); null
 * for an unknown format, bytes that don't decode, or a state of other text. Changes in it that wait
 * on others it lacks (a device saved before a missed broadcast reached it) don't show in its text,
 * and apply once those arrive.
 */
export function docFromState(state: Uint8Array, text: string): Y.Doc | null {
  const update = updateFromStored(state);
  if (!update) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdateV2(doc, update);
  } catch {
    doc.destroy();
    return null;
  }
  if (textOf(doc).toString() !== text) {
    doc.destroy();
    return null;
  }
  return doc;
}

/**
 * The doc a clip's stored text holds: its state when that holds `text`, else a seed of it from
 * `stored`, with the stored updates merged in. Every device that reads the same text grows the
 * same doc, so their changes merge.
 */
export function docOfStored({
  text,
  state,
  updates,
  stored,
}: {
  text: string;
  state: Uint8Array | null;
  updates: readonly Uint8Array[];
  stored: string;
}): Y.Doc {
  const doc = (state && docFromState(state, text)) ?? seedDoc(text, stored);
  applyStored(doc, updates);
  return doc;
}
