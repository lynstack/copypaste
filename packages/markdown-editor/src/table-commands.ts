import type { EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { cellText, gridOf, gridWritten, type Grid } from "./table-grid.ts";
import { alignOf, selectedCell, type Align, type InCell } from "./table-rows.ts";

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
    const edit = EDITS[command](gridOf(state, table, table.columns), at.index, at.cell);
    dispatch(
      state.update({
        ...gridWritten(state, table, edit.grid, edit),
        scrollIntoView: true,
        // Rows and columns, not text typed in a cell, whose pipes `keepCells` would escape.
        filter: false,
        userEvent: "input",
      }),
    );
    return true;
  };
