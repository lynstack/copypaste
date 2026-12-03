import * as Y from "yjs";
import { TEXT, textOf } from "./text-state.ts";

/**
 * A caret and its selection as positions that stay beside the same characters as the text
 * changes.
 */
export type Cursor = { anchor: Y.RelativePosition; head: Y.RelativePosition };

/** Bytes that give the length of the anchor's encoding, ahead of it. */
const LENGTH_BYTES = 2;

/** The selection from `anchor` to `head` (offsets into `doc`'s text), encoded to send. */
export function encodeCursor(doc: Y.Doc, anchor: number, head: number): Uint8Array<ArrayBuffer> {
  const text = textOf(doc);
  const a = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, anchor));
  const h = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, head));
  const bytes = new Uint8Array(LENGTH_BYTES + a.length + h.length);
  new DataView(bytes.buffer).setUint16(0, a.length);
  bytes.set(a, LENGTH_BYTES);
  bytes.set(h, LENGTH_BYTES + a.length);
  return bytes;
}

/**
 * Whether `position` is one `encodeCursor` makes: beside a character, or at the end of the
 * clip's text. Any other kind would make Yjs throw when it is resolved, or create a type in the
 * doc it is resolved in.
 */
const isInText = (position: Y.RelativePosition) =>
  position.type === null &&
  (position.item !== null ? position.tname === null : position.tname === TEXT);

/** The cursor `encodeCursor` encoded; null for bytes that don't decode to one. */
export function decodeCursor(bytes: Uint8Array): Cursor | null {
  if (bytes.length < LENGTH_BYTES) return null;
  const split = LENGTH_BYTES + new DataView(bytes.buffer, bytes.byteOffset).getUint16(0);
  if (split >= bytes.length) return null;
  try {
    const anchor = Y.decodeRelativePosition(bytes.subarray(LENGTH_BYTES, split));
    const head = Y.decodeRelativePosition(bytes.subarray(split));
    return isInText(anchor) && isInText(head) ? { anchor, head } : null;
  } catch {
    return null;
  }
}
