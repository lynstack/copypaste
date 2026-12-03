import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { changeBetween } from "./text-change.ts";

/** Where a selection in `before` ends up once the text becomes `after`. */
function selectionAfter(before: string, after: string, [from, to]: [number, number]) {
  const state = EditorState.create({ doc: before, selection: EditorSelection.range(from, to) });
  const next = state.update({ changes: changeBetween(before, after) }).state;
  expect(next.doc.toString()).toBe(after);
  const { anchor, head } = next.selection.main;
  return [anchor, head];
}

describe("changeBetween", () => {
  it("changes only what differs", () => {
    expect(changeBetween("hello world", "hello brave world")).toEqual({
      from: 6,
      to: 6,
      insert: "brave ",
    });
    expect(changeBetween("one two three", "one 2 three")).toEqual({ from: 4, to: 7, insert: "2" });
    expect(changeBetween("same", "same")).toEqual({ from: 4, to: 4, insert: "" });
  });

  it("keeps the caret when text is added after it", () => {
    expect(selectionAfter("hello", "hello world", [2, 2])).toEqual([2, 2]);
  });

  it("shifts the caret when text is inserted before it", () => {
    expect(selectionAfter("world", "hello world", [3, 3])).toEqual([9, 9]);
  });

  it("shifts a selection back when text before it is removed", () => {
    expect(selectionAfter("abc def", "def", [5, 7])).toEqual([1, 3]);
  });

  it("leaves the selection alone when nothing changed", () => {
    expect(selectionAfter("same", "same", [1, 3])).toEqual([1, 3]);
  });

  it("turns any text into any other", () => {
    for (const [before, after] of [
      ["", "new"],
      ["old", ""],
      ["aaa", "aa"],
      ["abcabc", "abc"],
    ] as const) {
      const { from, to, insert } = changeBetween(before, after);
      expect(before.slice(0, from) + insert + before.slice(to)).toBe(after);
    }
  });
});
