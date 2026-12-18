import { ensureSyntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState, StateCommand } from "@codemirror/state";
import { prefixOf } from "./line-formats.ts";
import { PARSE_BUDGET_MS, type SyntaxNode } from "./list-numbers.ts";

/** What one press of Tab indents a line by, as Obsidian does by default. */
export const INDENT = "\t";

/** The widest run of spaces Shift-Tab takes for one indent, where a line has no tab. */
const INDENT_SPACES = 4;

/** The innermost list item that starts on `pos`'s line, or null. */
export function itemOnLine(state: EditorState, pos: number): SyntaxNode | null {
  const line = state.doc.lineAt(pos);
  const tree = ensureSyntaxTree(state, line.to, PARSE_BUDGET_MS);
  const { quote, indent } = prefixOf(line.text);
  const markAt = line.from + quote.length + indent.length;
  for (let node = tree?.resolveInner(markAt, 1) ?? null; node; node = node.parent) {
    // An item starts at its marker, or in the indent before it.
    if (node.name === "ListItem") return node.from >= line.from ? node : null;
  }
  return null;
}

/**
 * What a line that goes on with `pos`'s line starts with: that line's quote markers and indent,
 * then spaces to the text of the item it starts.
 */
export function continuationOf(state: EditorState, pos: number): string {
  const { quote, indent, list } = prefixOf(state.doc.lineAt(pos).text);
  const width = itemOnLine(state, pos) ? list.length : 0;
  return `${quote}${indent}${" ".repeat(width)}`;
}

/** The items the selections' lines start, in order, none inside another of them. */
function selectedItems(state: EditorState): SyntaxNode[] {
  const items: SyntaxNode[] = [];
  for (const range of state.selection.ranges) {
    const last = state.doc.lineAt(range.to).number;
    for (let n = state.doc.lineAt(range.from).number; n <= last; n++) {
      const item = itemOnLine(state, state.doc.line(n).from);
      if (item && !items.some((other) => other.from <= item.from && item.to <= other.to)) {
        items.push(item);
      }
    }
  }
  return items;
}

/** How much of `indent` one Shift-Tab takes: a tab, or up to `INDENT_SPACES` spaces. */
export const oneIndent = (indent: string) =>
  indent.startsWith("\t") ? 1 : indent.slice(0, INDENT_SPACES).search(/[^ ]|$/);

/**
 * The changes that indent each line of `item`, what is nested in it too, by one `INDENT` after
 * its quote markers, or with `out` take one indent off it (`oneIndent`).
 */
function shiftItem(state: EditorState, item: SyntaxNode, out: boolean): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  const last = state.doc.lineAt(item.to).number;
  for (let n = state.doc.lineAt(item.from).number; n <= last; n++) {
    const line = state.doc.line(n);
    const { quote, indent } = prefixOf(line.text);
    const at = line.from + quote.length;
    if (out) changes.push({ from: at, to: at + oneIndent(indent) });
    else if (line.length > quote.length) changes.push({ from: at, insert: INDENT });
  }
  return changes;
}

/** The change that makes ordered `item` number 1, as the first of a list; none for a bullet. */
function numberedOne(state: EditorState, item: SyntaxNode | null): ChangeSpec[] {
  // An ordered item's marker is its number and one delimiter, a bullet's one character.
  return (item?.getChildren("ListMark") ?? [])
    .filter((mark) => mark.to - mark.from > 1)
    .map((mark) => ({ from: mark.from, to: mark.to - 1, insert: "1" }));
}

/** Whether an ordered list is nested in `item`, which an ordered item moved under it joins. */
const hasNumbers = (item: SyntaxNode) => item.getChild("OrderedList") !== null;

/** Dispatches `changes`, if any, as an edit of the user's, the selection kept on its text. */
const shifted =
  (
    userEvent: string,
    changesOf: (state: EditorState, items: SyntaxNode[]) => ChangeSpec[],
  ): StateCommand =>
  ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const items = selectedItems(state);
    if (items.length === 0) return false;
    const changes = state.changes(changesOf(state, items));
    if (!changes.empty) {
      dispatch(
        state.update({
          changes,
          selection: state.selection.map(changes, 1),
          scrollIntoView: true,
          userEvent,
        }),
      );
    }
    return true;
  };

/**
 * Tab in a list, as Obsidian's smart lists: nests the items the selections' lines start, with
 * what is nested in them, under the item before each; an item with none before it stays, so a
 * list never skips a level. An ordered item that starts a nested list becomes its number 1.
 * True on any line that starts a list item, so Tab stays in the text there; false elsewhere.
 */
export const indentListItems = shifted("input.indent", (state, items) =>
  items.flatMap((item) => {
    const before = item.prevSibling;
    if (!before) return [];
    return [
      ...shiftItem(state, item, false),
      ...(hasNumbers(before) ? [] : numberedOne(state, item)),
    ];
  }),
);

/**
 * Shift-Tab in a list: moves the nested items the selections' lines start out one level, with
 * what is nested in them. The items after one, left nested in it, start a list of their own:
 * the first of them becomes number 1 where it is ordered. True on any line that starts a list
 * item, false elsewhere.
 */
export const outdentListItems = shifted("delete.dedent", (state, items) =>
  items.flatMap((item) => {
    if (item.parent?.parent?.name !== "ListItem") return [];
    const after = item.nextSibling;
    const moved = items.some((other) => other.from === after?.from);
    return [
      ...shiftItem(state, item, true),
      ...(hasNumbers(item) || moved ? [] : numberedOne(state, after)),
    ];
  }),
);
