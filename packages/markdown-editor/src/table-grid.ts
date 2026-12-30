import type { EditorState, TransactionSpec } from "@codemirror/state";
import { delimiterCell, MIN_COLUMN_WIDTH, rowText } from "./table-format.ts";
import { alignOf, contentOf, type Align, type Table } from "./table-rows.ts";

/** A table as its cells' text: `rows[0]` is the header, and every row has a cell per column. */
export type Grid = { rows: string[][]; aligns: Align[] };

/** The text of a row's cell in `column`: a grid's rows have one for each column. */
export const cellText = (cells: readonly string[], column: number) => cells[column] ?? "";

/** The markup `table`'s lines after its first start with: a quote's, or a list item's indent. */
export const rowPrefix = (table: Table) =>
  table.divider.text.slice(0, table.dividerFrom - table.divider.from);

/** `table` as a `Grid` of its first `columns`: cells past them are left out. */
export function gridOf(state: EditorState, table: Table, columns: number): Grid {
  const rows = table.rows.map((row) =>
    Array.from({ length: columns }, (_, column) => {
      const cell = row.cells[column];
      if (!cell) return "";
      const { from, to } = contentOf(state, cell);
      return state.sliceDoc(from, to);
    }),
  );
  return { rows, aligns: Array.from({ length: columns }, (_, column) => alignOf(table, column)) };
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
 * What writes `grid` in `table`'s place, formatted, only what differs, with the caret at the end
 * of the text of the cell of `row` and `column`.
 */
export function gridWritten(
  state: EditorState,
  table: Table,
  grid: Grid,
  { row, column }: { row: number; column: number },
): Pick<TransactionSpec, "changes" | "selection"> {
  const start = state.doc.lineAt(table.from);
  const first = start.text.slice(0, table.from - start.from);
  const { text, endOf } = written(grid, first, rowPrefix(table));
  return {
    changes: changeFrom(start.from, state.sliceDoc(start.from, table.end), text),
    selection: { anchor: start.from + endOf(row, column) },
  };
}
