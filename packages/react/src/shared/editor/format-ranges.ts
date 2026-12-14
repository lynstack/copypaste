import { syntaxTree } from "@codemirror/language";
import type { EditorState, SelectionRange, TransactionSpec } from "@codemirror/state";
import type { Command } from "@codemirror/view";

/** Code blocks' syntax nodes: what is inside one is code, not Markdown. */
const CODE_BLOCKS: ReadonlySet<string> = new Set(["FencedCode", "CodeBlock"]);

/** Whether any of `[from, to]` is in a code block, its fences included. */
export function inCodeBlock(state: EditorState, from: number, to: number): boolean {
  let found = false;
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (found) return false;
      if (CODE_BLOCKS.has(node.name)) found = true;
      return undefined;
    },
  });
  return found;
}

/** The innermost node named `name` that holds all of `[from, to]`; null when none does. */
export function enclosing(state: EditorState, from: number, to: number, name: string) {
  for (let node = syntaxTree(state).resolveInner(from, 1); node.parent; node = node.parent) {
    if (node.name === name && node.from <= from && node.to >= to) return node;
  }
  return null;
}

/**
 * The innermost span named `name` (a link, an inline format) a range is in; null when none is.
 * A caret at a span's edge is outside it, as what is typed there is.
 */
export function spanAt(state: EditorState, range: { from: number; to: number }, name: string) {
  const node = enclosing(state, range.from, range.to, name);
  // `enclosing` starts from the node after a caret, never one that ends at it.
  const atStart = range.from === range.to && node?.from === range.from;
  return atStart ? null : node;
}

export const WORD = /[\p{L}\p{N}_]/u;
export const NOT_SPACE = /\S/;

/** Where a run of characters `char` matches starts and ends around `pos`; `[pos, pos]` if none. */
export function runAround(state: EditorState, pos: number, char: RegExp): [number, number] {
  const line = state.doc.lineAt(pos);
  const inRun = (ch: string | undefined) => ch !== undefined && char.test(ch);
  let start = pos - line.from;
  let end = start;
  while (inRun(line.text[start - 1])) start--;
  while (inRun(line.text[end])) end++;
  return [line.from + start, line.from + end];
}

/**
 * `range` without the spaces at its edges, which would keep its markup from parsing; a range of
 * spaces alone stays as it is.
 */
export function trimmed(state: EditorState, range: SelectionRange): [number, number] {
  const text = state.sliceDoc(range.from, range.to);
  const start = range.from + text.length - text.trimStart().length;
  const end = range.to - (text.length - text.trimEnd().length);
  return start < end ? [start, end] : [range.from, range.to];
}

/** Dispatches `spec`, scrolled to the selection, unless the text is read-only. */
export const formatCommand =
  (spec: (state: EditorState) => TransactionSpec): Command =>
  ({ state, dispatch }) => {
    if (state.readOnly) return false;
    dispatch(state.update(spec(state), { scrollIntoView: true }));
    return true;
  };
