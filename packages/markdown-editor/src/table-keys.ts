import {
  EditorSelection,
  Prec,
  type EditorState,
  type Extension,
  type Line,
} from "@codemirror/state";
import { keymap, type Command, type EditorView } from "@codemirror/view";
import { pastRow } from "./table-cells.ts";
import { MIN_COLUMN_WIDTH, rowText } from "./table-format.ts";
import {
  cellAt,
  contentOf,
  selectedCell,
  tablesIn,
  type InCell,
  type Range,
  type Table,
} from "./table-rows.ts";
import { selectedTable, selectTable } from "./table-selection.ts";

/** The markup `table`'s lines after its first start with: a quote's, or a list item's indent. */
export const rowPrefix = (table: Table) =>
  table.divider.text.slice(0, table.dividerFrom - table.divider.from);

/**
 * Adds an empty row to `table` under the line `after`, one of its own, with the caret in its
 * cell of `column`.
 */
function addRow(state: EditorState, table: Table, after: Line, column: number) {
  const prefix = rowPrefix(table);
  const cells = Array.from({ length: table.columns }, () => " ".repeat(MIN_COLUMN_WIDTH));
  const insert = `\n${prefix}${rowText(cells)}`;
  // Each cell before the caret's is its spaces and the three characters around a pipe.
  const anchor = after.to + 1 + prefix.length + 2 + column * (MIN_COLUMN_WIDTH + 3);
  return state.update({
    changes: { from: after.to, insert },
    selection: { anchor },
    scrollIntoView: true,
    // A row, not text typed in a cell, whose pipes `keepCells` would escape.
    filter: false,
    userEvent: "input",
  });
}

/** The last line of the table `at` is in its last row of: under the header, the delimiter row. */
const lastLine = ({ table, row, index }: InCell) => (index === 0 ? table.divider : row.line);

/** The selection of all of `cell`'s text, as Tab enters a cell. */
function textOf(state: EditorState, cell: Range) {
  const { from, to } = contentOf(state, cell);
  return EditorSelection.range(from, to);
}

/** Tab in a table: selects the next cell's text; past the last cell, adds a row. */
export const nextCell: Command = ({ state, dispatch }) => {
  const at = selectedCell(state);
  if (!at) return false;
  const cell = at.row.cells[at.cell + 1] ?? at.table.rows[at.index + 1]?.cells[0];
  const tr = cell
    ? state.update({ selection: textOf(state, cell), scrollIntoView: true, userEvent: "select" })
    : state.readOnly
      ? null
      : addRow(state, at.table, lastLine(at), 0);
  if (tr) dispatch(tr);
  return true;
};

/** Shift-Tab in a table: selects the text of the cell before; in the first cell, stays. */
export const previousCell: Command = ({ state, dispatch }) => {
  const at = selectedCell(state);
  if (!at) return false;
  const cell = at.row.cells[at.cell - 1] ?? at.table.rows[at.index - 1]?.cells.at(-1);
  if (cell) {
    dispatch(
      state.update({ selection: textOf(state, cell), scrollIntoView: true, userEvent: "select" }),
    );
  }
  return true;
};

/**
 * Enter in a table: to the end of the text of the cell below; under the last row, adds a row and
 * goes to its cell of the same column. On the delimiter row, where a table is typed by hand:
 * adds the first row under it.
 */
export const cellBelow: Command = ({ state, dispatch }) => {
  const { main } = state.selection;
  const typing = main.empty ? cellAt(state, main.head) : null;
  if (typing && !typing.row && !state.readOnly && typing.table.rows.length === 1) {
    dispatch(addRow(state, typing.table, typing.table.divider, 0));
    return true;
  }
  const at = selectedCell(state);
  if (!at) return false;
  const below = at.table.rows[at.index + 1];
  const cell = below?.cells[Math.min(at.cell, below.cells.length - 1)];
  const tr = cell
    ? state.update({
        selection: { anchor: contentOf(state, cell).to },
        scrollIntoView: true,
        userEvent: "select",
      })
    : below || state.readOnly
      ? null
      : addRow(state, at.table, lastLine(at), at.cell);
  if (tr) dispatch(tr);
  return true;
};

/** Shift-Enter in a cell: a line break as a cell holds one, `<br>`. */
export const breakInCell: Command = ({ state, dispatch }) => {
  if (!selectedCell(state)) return false;
  if (!state.readOnly) {
    dispatch(state.update(state.replaceSelection("<br>"), { userEvent: "input" }));
  }
  return true;
};

/** Mod-A in a cell: selects the cell's text. */
export const selectCell: Command = ({ state, dispatch }) => {
  const at = selectedCell(state);
  if (!at) return false;
  dispatch(state.update({ selection: textOf(state, at.range), userEvent: "select" }));
  return true;
};

/**
 * Up or Down on the line beside a table, past that line's last row of text it wraps onto: into
 * the table's first cell in the row next to it. False elsewhere.
 */
function intoTable(view: EditorView, forward: boolean) {
  const { state } = view;
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  const moved = view.moveVertically(main, forward).head;
  if (line.from <= moved && moved <= line.to && moved !== main.head) return false;
  const number = line.number + (forward ? 1 : -1);
  if (number < 1 || number > state.doc.lines) return false;
  const cell = cellAt(state, state.doc.line(number).from)?.row?.cells[0];
  if (!cell) return false;
  const text = contentOf(state, cell);
  view.dispatch({
    selection: { anchor: forward ? text.from : text.to },
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

/**
 * Where Up (`forward` false) or Down goes within `cell`, on the line of its text drawn above or
 * below the caret's; null where its text has none there. Read from what is drawn: CodeMirror's
 * own moves read a row's cells, side by side, as one line.
 */
function lineInCell(view: EditorView, cell: Range, forward: boolean): number | null {
  const { head } = view.state.selection.main;
  const caret = view.coordsAtPos(head);
  const { node } = view.domAtPos(head);
  const box = (node instanceof Element ? node : node.parentElement)
    ?.closest(".cm-md-cell")
    ?.getBoundingClientRect();
  if (!caret || !box) return null;
  const y = forward
    ? caret.bottom + view.defaultLineHeight / 2
    : caret.top - view.defaultLineHeight / 2;
  if (y <= box.top || y >= box.bottom) return null;
  const pos = view.posAtCoords({ x: caret.left, y });
  return pos !== null && pos !== head && cell.from <= pos && pos <= cell.to ? pos : null;
}

/**
 * Up and Down in a table: within a cell whose text wraps, to its line above or below; else to the
 * same column in the row above or below, or out of the table past its first or last row. The
 * grid's columns put a row's cells side by side, where moving by the lines drawn would skip rows.
 */
const verticalCell =
  (forward: boolean): Command =>
  (view) => {
    const { state } = view;
    if (!state.selection.main.empty) return false;
    const at = selectedCell(state);
    if (!at) return intoTable(view, forward);
    const within = lineInCell(view, at.range, forward);
    const next = at.table.rows[forward ? at.index + 1 : at.index - 1];
    const target = next?.cells[Math.min(at.cell, next.cells.length - 1)];
    const anchor =
      within ?? (target ? contentOf(state, target).to : pastRow(state, at.table, at.row, forward));
    view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: "select" });
    return true;
  };

/**
 * Backspace at the start of a cell's text, and Delete at its end, do nothing, in an empty cell
 * too: the pipe and the padding beside the text stay.
 */
export const keepPipe =
  (forward: boolean): Command =>
  ({ state }) => {
    const at = selectedCell(state);
    const { main } = state.selection;
    if (!at || !main.empty || state.readOnly) return false;
    const text = contentOf(state, at.range);
    return main.head === (forward ? text.to : text.from);
  };

/**
 * Backspace at the start of the line under a table: selects the table, whole; again, deletes it
 * with its line. False elsewhere.
 */
export const deleteTableAbove: Command = ({ state, dispatch }) => {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  if (!main.empty || state.readOnly || main.head !== line.from) return false;
  const [table] = tablesIn(state, line.from - 1, line.from - 1, true);
  // The table's last row is the line above; its delimiter row, with no row under it, too.
  if (!table || cellAt(state, line.from)) return false;
  if (state.field(selectedTable, false) !== table.from) {
    dispatch(state.update({ effects: selectTable.of(table.from) }));
    return true;
  }
  const from = state.doc.lineAt(table.from).from;
  dispatch(
    state.update({
      changes: { from, to: line.from },
      selection: { anchor: from },
      scrollIntoView: true,
      userEvent: "delete",
    }),
  );
  return true;
};

/**
 * A table's keys, as Obsidian's table editor: Tab and Shift-Tab between cells, Enter to the cell
 * below, Shift-Enter for a line break in a cell, Up and Down between rows, Mod-A for the cell's
 * text, and Backspace under a table to select it, then delete it.
 */
export const tableKeys: Extension = Prec.highest(
  keymap.of([
    { key: "Tab", run: nextCell, shift: previousCell },
    { key: "ArrowDown", run: verticalCell(true) },
    { key: "ArrowUp", run: verticalCell(false) },
    { key: "Enter", run: cellBelow, shift: breakInCell },
    { key: "Mod-a", run: selectCell },
    { key: "Backspace", run: (view) => keepPipe(false)(view) || deleteTableAbove(view) },
    { key: "Delete", run: keepPipe(true) },
  ]),
);
