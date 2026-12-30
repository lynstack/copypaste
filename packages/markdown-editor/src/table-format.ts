import { EditorSelection, EditorState, type ChangeSpec, type Transaction } from "@codemirror/state";
import { cellAt, contentOf, tablesIn, type Align, type Table } from "./table-rows.ts";

/** The narrowest a column is written: a delimiter row's three dashes. */
export const MIN_COLUMN_WIDTH = 3;

/** A delimiter row's cell `width` characters wide, with the colons that say `align`. */
export function delimiterCell(align: Align, width: number): string {
  const left = align === "left" || align === "center" ? ":" : "";
  const right = align === "right" || align === "center" ? ":" : "";
  return `${left}${"-".repeat(width - left.length - right.length)}${right}`;
}

/** What a table's cell can't hold, as a cell's text: a line break, and a pipe unescaped. */
export const asCellText = (text: string) =>
  text.replace(/\r?\n/g, " ").replace(/(?<!\\)\|/g, "\\|");

/** A row's cells as written: a space each side of each, between pipes. */
export const rowText = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;

/**
 * The changes that write `table` as Obsidian's table editor does: each cell's text after one
 * space and padded to its column's width, a pipe at each end of every row, every row with a cell
 * for each of the header's columns, and the delimiter row's dashes as wide as their columns.
 * Only spaces, pipes and dashes change, each where it is, so a caret in a cell's text keeps its
 * place in it; one at the text's start can be left before the space written there.
 */
export function formatted(state: EditorState, table: Table): ChangeSpec[] {
  const texts = table.rows.map((row) =>
    row.cells.map((cell) => {
      const { from, to } = contentOf(state, cell);
      return state.sliceDoc(from, to);
    }),
  );
  const count = Math.max(...texts.map((cells) => cells.length));
  const widths = Array.from({ length: count }, (_, column) =>
    Math.max(MIN_COLUMN_WIDTH, ...texts.map((cells) => cells[column]?.length ?? 0)),
  );
  const widthOf = (column: number) => widths[column] ?? MIN_COLUMN_WIDTH;
  const changes: ChangeSpec[] = [];
  table.rows.forEach((row) => {
    const [first] = row.cells;
    const last = row.cells.at(-1);
    if (first?.from === row.from) changes.push({ from: row.from, insert: "|" });
    row.cells.forEach((cell, column) => {
      const text = state.sliceDoc(cell.from, cell.to);
      const width = widthOf(column);
      const kept = text.trim();
      const lead = kept ? text.length - text.trimStart().length : 0;
      if (kept && lead !== 1) changes.push({ from: cell.from, to: cell.from + lead, insert: " " });
      // A cell of spaces alone is all padding: its width, and a space each side.
      const pad = kept ? text.length - lead - kept.length : text.length;
      const wanted = kept ? width - kept.length + 1 : width + 2;
      if (pad < wanted) changes.push({ from: cell.to, insert: " ".repeat(wanted - pad) });
      if (pad > wanted) changes.push({ from: cell.to - (pad - wanted), to: cell.to });
    });
    const missing = widths.slice(row.cells.length, table.columns);
    const ending = [
      last?.to === row.to ? "|" : "",
      ...missing.map((width) => `${" ".repeat(width + 2)}|`),
    ].join("");
    if (ending) changes.push({ from: row.to, insert: ending });
  });
  const divider = rowText(
    table.aligns.map((align, column) => delimiterCell(align, widthOf(column))),
  );
  const { dividerFrom: from } = table;
  const to = table.divider.to;
  if (state.sliceDoc(from, to) !== divider) changes.push({ from, to, insert: divider });
  return changes;
}

/** `state`'s selection, each caret before a cell's text moved to the text's start. */
function inText(state: EditorState): EditorSelection {
  const ranges = state.selection.ranges.map((range) => {
    const at = range.empty ? cellAt(state, range.head) : null;
    const cell = at?.row?.cells[at.cell];
    if (!cell) return range;
    return EditorSelection.cursor(Math.max(range.head, contentOf(state, cell).from));
  });
  return EditorSelection.create(ranges, state.selection.mainIndex);
}

/**
 * Keeps a table formatted (`formatted`) as it is edited: an edit of this device's inside a table
 * formats that table, the caret staying in its cell's text. Obsidian formats a table when the
 * caret enters it; here a caret placed in text never writes to it. A table keeps its spaces
 * while its delimiter row is typed, which the dashes written for it would undo, and while another
 * device's edit, an undo or a composition (an IME's, whose text a change beside it would break)
 * applies.
 */
export const keepTablesFormatted = EditorState.transactionFilter.of((tr: Transaction) => {
  const typed = tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move");
  if (!tr.docChanged || !typed || tr.isUserEvent("input.type.compose")) return tr;
  const edited = new Set<number>();
  tr.changes.iterChangedRanges((fromA, toA) => {
    for (const table of tablesIn(tr.startState, fromA, toA, true)) {
      const { divider } = table;
      const inside = table.from <= fromA && toA <= table.to;
      const inDivider = divider.from <= fromA && toA <= divider.to;
      if (inside && !inDivider) edited.add(tr.changes.mapPos(table.from, -1));
    }
  });
  const changes = [...edited].flatMap((from) =>
    tablesIn(tr.state, from, from, true).flatMap((table) => formatted(tr.state, table)),
  );
  if (changes.length === 0) return tr;
  const selection = inText(tr.state.update({ changes }).state);
  return [tr, { changes, selection, sequential: true }];
});
