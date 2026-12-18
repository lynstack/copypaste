import type { EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { delimiterCell, MIN_COLUMN_WIDTH, rowText } from "./table-format.ts";
import { rowPrefix } from "./table-keys.ts";
import { alignOf, contentOf, selectedCell, type Align, type InCell } from "./table-rows.ts";

/** What a table's menu does to the row or the column of the caret's cell, or to its rows. */
export const TABLE_COMMANDS = [
  "rowAbove",
  "rowBelow",
  "rowUp",
  "rowDown",
  "duplicateRow",
  "deleteRow",
  "columnLeft",
  "columnRight",
  "columnToLeft",
  "columnToRight",
  "alignLeft",
  "alignCenter",
  "alignRight",
  "resetAlign",
  "duplicateColumn",
  "deleteColumn",
  "sortAscending",
  "sortDescending",
] as const;
export type TableCommand = (typeof TABLE_COMMANDS)[number];

/** A table as its cells' text: `rows[0]` is the header, and every row has a cell per column. */
type Grid = { rows: string[][]; aligns: Align[] };

/** `grid` after a command at the cell of `row` and `column`, and the cell the caret goes to. */
type Edit = (
  grid: Grid,
  row: number,
  column: number,
) => { grid: Grid; row: number; column: number };

const moved = <T>(items: readonly T[], from: number, to: number): T[] => {
  const rest = items.toSpliced(from, 1);
  return rest.toSpliced(to, 0, ...items.slice(from, from + 1));
};
const added = <T>(items: readonly T[], at: number, item: T): T[] => items.toSpliced(at, 0, item);
/** `items` with the one at `at` twice, the second right after the first. */
const doubled = <T>(items: readonly T[], at: number): T[] =>
  items.toSpliced(at + 1, 0, ...items.slice(at, at + 1));
/** The text of a row's cell in `column`: a grid's rows have one for each column. */
const cellText = (cells: readonly string[], column: number) => cells[column] ?? "";

const rowAt =
  (offset: 0 | 1): Edit =>
  (grid, row, column) => ({
    grid: {
      ...grid,
      rows: added(
        grid.rows,
        row + offset,
        grid.aligns.map(() => ""),
      ),
    },
    row: row + offset,
    column,
  });
const rowMoved =
  (step: -1 | 1): Edit =>
  (grid, row, column) => ({
    grid: { ...grid, rows: moved(grid.rows, row, row + step) },
    row: row + step,
    column,
  });
const columnAt =
  (offset: 0 | 1): Edit =>
  (grid, row, column) => ({
    grid: {
      rows: grid.rows.map((cells) => added(cells, column + offset, "")),
      aligns: added(grid.aligns, column + offset, null),
    },
    row,
    column: column + offset,
  });
const columnMoved =
  (step: -1 | 1): Edit =>
  (grid, row, column) => ({
    grid: {
      rows: grid.rows.map((cells) => moved(cells, column, column + step)),
      aligns: moved(grid.aligns, column, column + step),
    },
    row,
    column: column + step,
  });
const aligned =
  (align: Align): Edit =>
  (grid, row, column) => ({
    grid: { ...grid, aligns: grid.aligns.with(column, align) },
    row,
    column,
  });
const sorted =
  (direction: -1 | 1): Edit =>
  (grid, row, column) => {
    const own = grid.rows[row];
    const order = grid.rows
      .slice(1)
      .toSorted(
        (a, b) =>
          direction *
          cellText(a, column).localeCompare(cellText(b, column), undefined, { numeric: true }),
      );
    const rows = [...grid.rows.slice(0, 1), ...order];
    return { grid: { ...grid, rows }, row: rows.findIndex((cells) => cells === own), column };
  };

const EDITS: Record<TableCommand, Edit> = {
  rowAbove: rowAt(0),
  rowBelow: rowAt(1),
  rowUp: rowMoved(-1),
  rowDown: rowMoved(1),
  duplicateRow: (grid, row, column) => ({
    grid: { ...grid, rows: doubled(grid.rows, row) },
    row: row + 1,
    column,
  }),
  deleteRow: (grid, row, column) => ({
    grid: { ...grid, rows: grid.rows.toSpliced(row, 1) },
    row: Math.min(row, grid.rows.length - 2),
    column,
  }),
  columnLeft: columnAt(0),
  columnRight: columnAt(1),
  columnToLeft: columnMoved(-1),
  columnToRight: columnMoved(1),
  alignLeft: aligned("left"),
  alignCenter: aligned("center"),
  alignRight: aligned("right"),
  resetAlign: aligned(null),
  duplicateColumn: (grid, row, column) => ({
    grid: {
      rows: grid.rows.map((cells) => doubled(cells, column)),
      aligns: doubled(grid.aligns, column),
    },
    row,
    column: column + 1,
  }),
  deleteColumn: (grid, row, column) => ({
    grid: {
      rows: grid.rows.map((cells) => cells.toSpliced(column, 1)),
      aligns: grid.aligns.toSpliced(column, 1),
    },
    row,
    column: Math.min(column, grid.aligns.length - 2),
  }),
  sortAscending: sorted(1),
  sortDescending: sorted(-1),
};

/**
 * Whether each command has something to do at `at`: the header stays the first row, so no row
 * goes above it and it is neither moved nor deleted, and the first row under it doesn't move
 * up; a row or a column at an edge doesn't move past it; a column isn't given the alignment it
 * has; a table keeps one column; sorting needs two rows under the header.
 */
function available({ table, index, cell }: InCell): Record<TableCommand, boolean> {
  const rows = table.rows.length;
  const body = index > 0;
  const align = alignOf(table, cell);
  return {
    rowAbove: body,
    rowBelow: true,
    rowUp: index > 1,
    rowDown: body && index < rows - 1,
    duplicateRow: true,
    deleteRow: body,
    columnLeft: true,
    columnRight: true,
    columnToLeft: cell > 0,
    columnToRight: cell < table.columns - 1,
    alignLeft: align !== "left",
    alignCenter: align !== "center",
    alignRight: align !== "right",
    resetAlign: align !== null,
    duplicateColumn: true,
    deleteColumn: table.columns > 1,
    sortAscending: rows > 2,
    sortDescending: rows > 2,
  };
}

/**
 * The commands that would change the table the selection is in (`available`), and how the
 * column of its cell is aligned; null outside a table's cells, in a cell past the header's
 * columns, and in read-only text.
 */
export function tableCommandsAt(
  state: EditorState,
): { can: Record<TableCommand, boolean>; align: Align } | null {
  const at = selectedCell(state);
  if (!at || state.readOnly || at.cell >= at.table.columns) return null;
  return { can: available(at), align: alignOf(at.table, at.cell) };
}

/** The table `at` is in, as a `Grid`: cells past the header's columns are left out. */
function gridOf(state: EditorState, { table }: InCell): Grid {
  const rows = table.rows.map((row) =>
    Array.from({ length: table.columns }, (_, column) => {
      const cell = row.cells[column];
      if (!cell) return "";
      const { from, to } = contentOf(state, cell);
      return state.sliceDoc(from, to);
    }),
  );
  return { rows, aligns: table.aligns.slice(0, table.columns) };
}

/**
 * `grid` as a table's lines, formatted (`formatted` in table-format.ts writes the same): the
 * header's after `first`, the markup its line starts with, the others' after `prefix`; and where
 * in them the text of each cell ends, an empty cell's after its first space, where `contentOf`
 * places its caret.
 */
function written(grid: Grid, first: string, prefix: string) {
  const columns = grid.aligns.map((align, column) => ({
    align,
    width: Math.max(MIN_COLUMN_WIDTH, ...grid.rows.map((cells) => cellText(cells, column).length)),
  }));
  const divider = rowText(columns.map(({ align, width }) => delimiterCell(align, width)));
  const lines: string[] = [];
  const ends = new Map<string, number>();
  let length = 0;
  const write = (line: string) => {
    lines.push(line);
    // And the line break after it.
    length += line.length + 1;
  };
  grid.rows.forEach((cells, row) => {
    const start = row === 0 ? first : prefix;
    // Past the first pipe and its space, then each cell before with the three characters around
    // the pipe after it.
    let at = length + start.length + 2;
    const padded = columns.map(({ width }, column) => {
      const text = cellText(cells, column);
      ends.set(`${row}:${column}`, at + text.length);
      at += width + 3;
      return text.padEnd(width);
    });
    write(`${start}${rowText(padded)}`);
    if (row === 0) write(`${prefix}${divider}`);
  });
  return {
    text: lines.join("\n"),
    /** Where the text of the cell of `row` and `column` ends, from the first line's start. */
    endOf: (row: number, column: number) => ends.get(`${row}:${column}`) ?? 0,
  };
}

/** The change from `before` to `after` at `from`, without what they share at each end. */
function changeFrom(from: number, before: string, after: string) {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  return {
    from: from + start,
    to: from + before.length - end,
    insert: after.slice(start, after.length - end),
  };
}

/**
 * What runs `command` on the table the selection is in, at its cell, and leaves the caret at the
 * end of the text of that cell, where it went; false where the command has nothing to do
 * (`tableCommandsAt`). The table is written formatted.
 */
export const tableCommand =
  (command: TableCommand): Command =>
  ({ state, dispatch }) => {
    const at = selectedCell(state);
    if (!at || !tableCommandsAt(state)?.can[command]) return false;
    const { table } = at;
    const start = state.doc.lineAt(table.from);
    const edit = EDITS[command](gridOf(state, at), at.index, at.cell);
    const first = start.text.slice(0, table.from - start.from);
    const { text, endOf } = written(edit.grid, first, rowPrefix(table));
    dispatch(
      state.update({
        changes: changeFrom(start.from, state.sliceDoc(start.from, table.end), text),
        selection: { anchor: start.from + endOf(edit.row, edit.column) },
        scrollIntoView: true,
        // Rows and columns, not text typed in a cell, whose pipes `keepCells` would escape.
        filter: false,
        userEvent: "input",
      }),
    );
    return true;
  };
