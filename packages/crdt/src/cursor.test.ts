import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { decodeCursor, encodeCursor } from "./cursor.ts";
import { seedDoc, textOf } from "./text-state.ts";

const offsetIn = (doc: Y.Doc, position: Y.RelativePosition) =>
  Y.createAbsolutePositionFromRelativePosition(position, doc)?.index;

describe("encodeCursor", () => {
  it("decodes to the same selection on another device's copy of the text", () => {
    const here = seedDoc("hello world", "s");
    const there = seedDoc("hello world", "s");
    const cursor = decodeCursor(encodeCursor(here, 6, 11));
    if (!cursor) throw new Error("No cursor decoded");
    expect([offsetIn(there, cursor.anchor), offsetIn(there, cursor.head)]).toEqual([6, 11]);
  });

  it("stays beside the same words when text is added before them", () => {
    const doc = seedDoc("hello world", "s");
    const cursor = decodeCursor(encodeCursor(doc, 6, 6));
    textOf(doc).insert(0, ">> ");
    expect(cursor && offsetIn(doc, cursor.head)).toBe(9);
  });

  it("decodes nothing from bytes it didn't encode", () => {
    expect(decodeCursor(new Uint8Array())).toBeNull();
    expect(decodeCursor(new Uint8Array([0, 9, 1, 2]))).toBeNull();
    expect(decodeCursor(new Uint8Array([0, 1, 255]))).toBeNull();
  });

  it("decodes no position Yjs couldn't resolve, nor one in another type of the doc", () => {
    // A position of an unknown kind (3) resolves with an error.
    expect(decodeCursor(new Uint8Array([0, 1, 3, 3]))).toBeNull();
    const elsewhere = new Y.Doc().getText("evil");
    const foreign = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(elsewhere, 0));
    expect(decodeCursor(new Uint8Array([0, foreign.length, ...foreign, ...foreign]))).toBeNull();
  });

  it("decodes a caret at the end of the text", () => {
    const doc = seedDoc("hello", "s");
    const cursor = decodeCursor(encodeCursor(doc, 5, 5));
    expect(cursor && offsetIn(doc, cursor.head)).toBe(5);
  });
});
