import { ensureSyntaxTree } from "@codemirror/language";
import {
  Prec,
  type ChangeSpec,
  type EditorState,
  type Extension,
  type StateCommand,
} from "@codemirror/state";
import { keymap, type Command } from "@codemirror/view";
import { autoPair, deletePair } from "./auto-pair.ts";
import { pasteInBlocks } from "./block-paste.ts";
import { inCodeBlock } from "./format-ranges.ts";
import { linesOf, prefixOf } from "./line-formats.ts";
import {
  continuationOf,
  INDENT,
  indentListItems,
  itemOnLine,
  oneIndent,
  outdentListItems,
} from "./list-items.ts";
import { itemAround, keepListsNumbered, PARSE_BUDGET_MS } from "./list-numbers.ts";
import { formatTyped, leaveFormat, pendingText } from "./pending-formats.ts";
import { caretInCells, keepCells } from "./table-cells.ts";
import { keepTablesFormatted } from "./table-format.ts";
import { tableKeys } from "./table-keys.ts";
import { notePastedCells } from "./table-paste.ts";
import { selectedTable } from "./table-selection.ts";

/** A list marker's number, in `1.` or `1)`. */
const NUMBER = /^\d+/;

/**
 * The markup that starts an item beside the one `text` starts, quote markers and indent
 * included: the same marker, its number `step` higher, with an unchecked box after a task's.
 */
function itemStart(text: string, step: 0 | 1): string {
  const { quote, indent, list, box } = prefixOf(text);
  const marker = list.slice(0, list.length - box.length);
  const next = marker.replace(NUMBER, (number) => `${Number(number) + step}`);
  return `${quote}${indent}${next}${box ? "[ ] " : ""}`;
}

/** The main selection's caret, where a key works on its line: one caret, outside code. */
function caretOf(state: EditorState): number | null {
  const { main } = state.selection;
  if (state.readOnly || state.selection.ranges.length > 1 || !main.empty) return null;
  // In a code block, `-` and `>` are just characters.
  return inCodeBlock(state, main.head, main.head) ? null : main.head;
}

/** Inserts `insert` at `pos`, as typed, with the caret after it. */
const typed = (state: EditorState, pos: number, insert: string) =>
  state.update({
    changes: { from: pos, insert },
    selection: { anchor: pos + insert.length },
    scrollIntoView: true,
    userEvent: "input",
  });

/**
 * Enter in a list item or a quote, as Obsidian's smart lists. In an item, or on a line indented
 * under it: starts the next item, with the same marker (an unchecked box after a task's), or
 * from the end of an item that has a list nested in it, that list's first item. In an empty
 * item: moves it out one level where it is nested (`outdentListItems`), else removes its marker,
 * ending the list. In a quote: goes on quoting, and on an empty quoted line ends the quote,
 * leaving that line blank. False before the line's markup, with a selection, in code, and in a
 * paragraph typed right after a list.
 */
export const continueList: Command = (view) => {
  const { state, dispatch } = view;
  const head = caretOf(state);
  if (head === null) return false;
  const line = state.doc.lineAt(head);
  const { quote, indent, list } = prefixOf(line.text);
  const tree = ensureSyntaxTree(state, line.to, PARSE_BUDGET_MS);
  // An item's first line starts it; a line it goes on to is only inside it.
  const item = itemOnLine(state, head) ?? (tree && itemAround(tree, head, -1));
  const first = item ? state.doc.lineAt(item.from) : line;

  if (!item || !prefixOf(first.text).list) {
    const quoted = line.from + quote.length;
    if (!quote || head < quoted) return false;
    if (quoted < line.to) dispatch(typed(state, head, `\n${quote}`));
    else {
      dispatch(
        state.update({
          changes: { from: line.from, to: line.to, insert: "\n" },
          selection: { anchor: line.from + 1 },
          scrollIntoView: true,
          userEvent: "input",
        }),
      );
    }
    return true;
  }
  if (first.number !== line.number) {
    // A line indented under an item goes on with it, and Enter there starts the item after it. A
    // line at the marker's indent or before it only reads as the item's: a paragraph typed
    // after the list, which Enter leaves a paragraph.
    if (indent.length <= prefixOf(first.text).indent.length) return false;
    dispatch(typed(state, head, `\n${itemStart(first.text, 1)}`));
    return true;
  }
  const markupEnd = line.from + quote.length + indent.length + list.length;
  if (head < markupEnd) return false;
  if (markupEnd === line.to) {
    if (item.parent?.parent?.name === "ListItem") return outdentListItems(view);
    dispatch(
      state.update({
        changes: { from: line.from + quote.length, to: line.to },
        userEvent: "delete",
      }),
    );
    return true;
  }
  const nested = item.getChild("BulletList") ?? item.getChild("OrderedList");
  const child = head === line.to ? nested?.getChild("ListItem") : null;
  const start = child ? itemStart(state.doc.lineAt(child.from).text, 0) : itemStart(line.text, 1);
  dispatch(typed(state, head, `\n${start}`));
  return true;
};

/**
 * Shift-Enter in a list item's first line or a quote: a new line of the same item, indented to
 * its text, or of the same quote, with the line's indent. False elsewhere, where it is a plain
 * new line.
 */
export const continueLine: Command = ({ state, dispatch }) => {
  const head = caretOf(state);
  if (head === null) return false;
  const line = state.doc.lineAt(head);
  const { quote, indent, list } = prefixOf(line.text);
  const width = itemOnLine(state, head) ? list.length : 0;
  if (!quote && width === 0) return false;
  if (head < line.from + quote.length + indent.length + width) return false;
  dispatch(typed(state, head, `\n${continuationOf(state, head)}`));
  return true;
};

/**
 * Tab or, with `out`, Shift-Tab where every selection's lines are code: indents each line by
 * one `INDENT`, or takes one indent off it. False elsewhere, where Tab moves focus as on any
 * page (Obsidian, an app, indents the line).
 */
const shiftCode =
  (out: boolean): StateCommand =>
  ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const lines = new Map(
      state.selection.ranges.flatMap((range) =>
        linesOf(state, range).map(({ line }) => [line.number, line] as const),
      ),
    );
    if (![...lines.values()].every((line) => inCodeBlock(state, line.from, line.to))) return false;
    const changes = [...lines.values()].map((line): ChangeSpec =>
      out
        ? { from: line.from, to: line.from + oneIndent(line.text) }
        : { from: line.from, insert: INDENT },
    );
    const set = state.changes(changes);
    dispatch(
      state.update({
        changes: set,
        selection: state.selection.map(set, 1),
        scrollIntoView: true,
        userEvent: out ? "delete.dedent" : "input.indent",
      }),
    );
    return true;
  };

/**
 * Tab: nests the list items the selections' lines start (`indentListItems`), or indents the
 * lines where all are code. False elsewhere.
 */
export const indentLines: StateCommand = (target) =>
  indentListItems(target) || shiftCode(false)(target);

/** Shift-Tab: moves those list items out one level, or takes an indent off lines all code. */
export const outdentLines: StateCommand = (target) =>
  outdentListItems(target) || shiftCode(true)(target);

/** Whether `command` would change `state`'s text: run with nowhere to dispatch to. */
function wouldChange(command: StateCommand, state: EditorState) {
  let changed = false;
  command({ state, dispatch: (tr) => void (changed = tr.docChanged) });
  return changed;
}

/**
 * Which of `indentLines` and `outdentLines` would change the selections' lines: neither outside
 * lists and code or in read-only text, nor `indent` on an item with none before it to nest
 * under, nor `outdent` on lines with no level to leave.
 */
export const lineShiftsAt = (state: EditorState) => ({
  canIndent: wouldChange(indentLines, state),
  canOutdent: wouldChange(outdentLines, state),
});

const continueText: Command = (view) => leaveFormat(view) || continueList(view);

const keys: Extension = [
  Prec.high(
    keymap.of([
      { key: "Enter", run: continueText, shift: continueLine },
      { key: "Backspace", run: deletePair },
      { key: "Tab", run: indentLines, shift: outdentLines },
    ]),
  ),
  autoPair,
  pendingText,
  // Filters run from the last: a list is numbered once what is pasted in it is in place.
  keepListsNumbered,
  pasteInBlocks,
];

/**
 * The keys that work with Markdown's text as Obsidian's do: Enter and Shift-Enter in lists and
 * quotes, Tab and Shift-Tab in lists and code, ordered lists kept numbered
 * (`keepListsNumbered`), what is pasted in a quote or a list kept in it (`pasteInBlocks`), and
 * brackets, quotes, marks and fences closed as they are typed (`autoPair`), a pair deleted by
 * one Backspace. A format turned on with nothing to put it on goes on the text typed next
 * (`formatTyped`), and Enter then leaves it (`leaveFormat`). Escape, then Tab, always moves
 * focus (CodeMirror's tab focus mode).
 */
export const textKeys: Extension = [keys, formatTyped];

/**
 * `textKeys`, and in a table drawn as a grid its own keys (`tableKeys`), the caret and every
 * edit kept in its cells (`caretInCells`, `keepCells`), cells pasted each in its own
 * (`notePastedCells`), and its text formatted (`keepTablesFormatted`).
 */
export const markdownKeys: Extension = [
  keys,
  selectedTable,
  notePastedCells,
  tableKeys,
  // From the last too: an edit is kept in its cells, gets its format, then the table its widths.
  keepTablesFormatted,
  formatTyped,
  keepCells,
  caretInCells,
];
