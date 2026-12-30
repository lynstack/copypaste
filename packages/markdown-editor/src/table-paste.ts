import {
  StateEffect,
  StateField,
  type Extension,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { asCellText } from "./table-format.ts";
import { gridOf, gridWritten } from "./table-grid.ts";
import { cellAt } from "./table-rows.ts";

const cellsCopied = StateEffect.define<boolean>();

/** Whether what is being pasted was copied from a table: the clipboard's HTML says so. */
const fromTable = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) =>
    tr.effects.reduce((is, effect) => (effect.is(cellsCopied) ? effect.value : is), value),
});

/**
 * Notes, before a paste is read, whether it comes from a table (`fromTable`): a column copied from
 * a spreadsheet is lines of plain text, as any other text is.
 */
export const notePastedCells: Extension = [
  fromTable,
  EditorView.domEventObservers({
    paste(event, view) {
      const cells = /<table[\s>]/i.test(event.clipboardData?.getData("text/html") ?? "");
      if (cells !== view.state.field(fromTable)) {
        view.dispatch({ effects: cellsCopied.of(cells) });
      }
    },
  }),
];

/**
 * One value of cells copied from a spreadsheet, and the tab, line break or end after it. A value
 * that holds one of these or a quote is in quotes there, its own quotes doubled.
 */
const VALUE = /(?:"((?:[^"]|"")*)"|([^\t\n]*))(\t|\n|$)/g;

/** The rows of `text`, their values set apart by tabs, each as a cell's text. */
function tabbedRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  for (const [, quoted, plain = "", end] of text.matchAll(VALUE)) {
    // Quotes around a value that needs none are its own.
    const own = quoted === undefined ? plain : `"${quoted}"`;
    const value = quoted && /[\t\n]|""/.test(quoted) ? quoted.replaceAll('""', '"') : own;
    row.push(asCellText(value.trim().replaceAll("\n", "<br>")));
    if (end === "\t") continue;
    rows.push(row);
    row = [];
    // The pattern matches once more, nothing, after a value that ends the text.
    if (end === "") break;
  }
  return rows;
}

/** `text` as the rows of a Markdown table, its delimiter row left out; null if it is none. */
function pipedRows(text: string): string[][] | null {
  const lines = text.split("\n").map((line) => line.trim());
  const rows = lines.map((line) =>
    line
      .replace(/^\|/, "")
      .replace(/(?<!\\)\|$/, "")
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim()),
  );
  const [header, divider] = rows;
  const delimited =
    lines[0]?.includes("|") &&
    header?.length === divider?.length &&
    divider?.every((cell) => /^:?-+:?$/.test(cell));
  if (delimited) return rows.toSpliced(1, 1);
  return lines.every((line) => /^\|.*[^\\]\|$/.test(line)) ? rows : null;
}

/**
 * How many cells a paste of `pasted` rows or columns fills where `selected` are: all of them,
 * repeated, where they hold it a whole number of times, else what it has, once.
 */
const filled = (selected: number, pasted: number) => (selected % pasted === 0 ? selected : pasted);

/**
 * What a paste writes where it puts values in a table's cells, as Obsidian's table editor does;
 * null for any other edit. Cells copied from a spreadsheet, a web page or a Markdown table go
 * each in a cell of its own, in place of its text, from the caret's on, with the rows and
 * columns the table lacks added; over a selection that crosses cells, any text does, from the
 * first cell of the block between the selection's two ends, repeated where it fits
 * (`filled`), each of its lines a row. The caret goes after the last value.
 */
export function pastedInCells(tr: Transaction): TransactionSpec | null {
  const { startState: state } = tr;
  const { main, ranges } = state.selection;
  if (!tr.isUserEvent("input.paste") || ranges.length > 1) return null;
  const inserts: string[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    const here = from === main.from && to === main.to;
    inserts.push(here ? inserted.toString() : "");
  }, true);
  const [pasted, ...elsewhere] = inserts;
  const start = cellAt(state, main.from);
  const end = cellAt(state, main.to);
  if (!pasted || elsewhere.length > 0 || !start || !end || start.table.from !== end.table.from)
    return null;
  if (start.cell < 0 || end.cell < 0) return null;

  const crosses = start.index !== end.index || start.cell !== end.cell;
  // A spreadsheet ends what it copies with a line break.
  const text = pasted.replace(/\n$/, "");
  const lines = crosses || state.field(fromTable, false) === true;
  const cells = pipedRows(text) ?? (lines || text.includes("\t") ? tabbedRows(text) : []);
  const width = Math.max(0, ...cells.map((row) => row.length));
  if (width === 0 || (!crosses && width * cells.length === 1)) return null;

  const top = start.index;
  const left = Math.min(start.cell, end.cell);
  const bottom = top + filled(end.index - top + 1, cells.length) - 1;
  const right = left + filled(Math.abs(end.cell - start.cell) + 1, width) - 1;
  const { table } = start;
  // Cells past the header's columns are kept too, under a header made as wide.
  const columns = Math.max(right + 1, ...table.rows.map((row) => row.cells.length));
  const grid = gridOf(state, table, columns);
  const rows = Array.from({ length: Math.max(bottom + 1, grid.rows.length) }, (_, row) =>
    grid.aligns.map((_align, column) => {
      const inBlock = row >= top && row <= bottom && column >= left && column <= right;
      if (!inBlock) return grid.rows[row]?.[column] ?? "";
      return cells[(row - top) % cells.length]?.[(column - left) % width] ?? "";
    }),
  );
  return {
    ...gridWritten(state, table, { ...grid, rows }, { row: bottom, column: right }),
    effects: tr.effects,
    scrollIntoView: true,
    // No longer a paste of text, which `pasteInBlocks` would quote line by line.
    userEvent: "input",
  };
}
