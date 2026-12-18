import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, Line } from "@codemirror/state";
import { PARSE_BUDGET_MS, type SyntaxNode } from "./list-numbers.ts";

/** A part of the text: from its start to its end. */
export type Range = { from: number; to: number };

/** How a column's text lines up, as its delimiter row says (`:--`, `:-:`, `--:`), if it does. */
export type Align = "left" | "center" | "right" | null;

/**
 * A row of a table, its header included. Its `cells` are what lies between its pipes, the spaces
 * that pad them too; `from` is where it starts, after the markup of a quote or a list item its
 * table is in, and `to` where its last character that is no space ends.
 */
export type Row = { line: Line; from: number; to: number; cells: Range[] };

/**
 * A table: its `rows`, the header first, the delimiter row under the header, the alignment that
 * row gives each column, and how many `columns` its header has.
 */
export type Table = {
  from: number;
  to: number;
  /** Where its last line ends, the spaces after its last pipe too. */
  end: number;
  rows: Row[];
  divider: Line;
  /** Where the delimiter row starts on its line, after a quote's or a list item's markup. */
  dividerFrom: number;
  aligns: Align[];
  columns: number;
};

const ALIGN = /^\s*(:?)-+(:?)\s*$/;

/** The alignment of each column a delimiter row's `text` names. */
export function alignsOf(text: string): Align[] {
  const inner = text.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split("|").map((cell) => {
    const [, left, right] = ALIGN.exec(cell) ?? [];
    return left && right ? "center" : right ? "right" : left ? "left" : null;
  });
}

/** `node`, a table's header or row, as a `Row`. */
function rowOf(state: EditorState, node: SyntaxNode): Row {
  const line = state.doc.lineAt(node.from);
  const to = line.from + line.text.trimEnd().length;
  const cells: Range[] = [];
  let start = node.from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name !== "TableDelimiter") continue;
    // A pipe that starts the row has no cell before it: it is the row's edge.
    if (child.from > node.from) cells.push({ from: start, to: child.from });
    start = child.to;
  }
  if (start < to) cells.push({ from: start, to });
  return { line, from: node.from, to, cells };
}

/** `node`, a `Table` syntax node, as a `Table`: its header and delimiter row are always there. */
function tableOf(state: EditorState, node: SyntaxNode): Table | null {
  const header = node.getChild("TableHeader");
  const delimiter = node.getChild("TableDelimiter");
  if (!header || !delimiter) return null;
  const rows = [header, ...node.getChildren("TableRow")].map((row) => rowOf(state, row));
  return {
    from: node.from,
    to: node.to,
    end: state.doc.lineAt(node.to).to,
    rows,
    divider: state.doc.lineAt(delimiter.from),
    dividerFrom: delimiter.from,
    aligns: alignsOf(state.sliceDoc(delimiter.from, delimiter.to)),
    columns: rowOf(state, header).cells.length,
  };
}

/** How `table`'s column `n` is aligned; null too for a cell past the header's columns. */
export const alignOf = (table: Table, n: number): Align => table.aligns[n] ?? null;

/** The blocks a table can be in. */
const HOLDS_TABLES = new Set(["Document", "Blockquote", "BulletList", "OrderedList", "ListItem"]);

/**
 * The tables overlapping or touching `[from, to]`, in order, as far as the text is parsed: a key
 * waits a moment (`PARSE_BUDGET_MS`) for the parser to reach `to`, what draws takes what is there.
 */
export function tablesIn(state: EditorState, from: number, to: number, wait = false): Table[] {
  const tables: Table[] = [];
  const tree = (wait ? ensureSyntaxTree(state, to, PARSE_BUDGET_MS) : null) ?? syntaxTree(state);
  tree.iterate({
    // A position just past a table's last character is on its last row too.
    from: from - 1,
    to: to + 1,
    enter: ({ name, node }) => {
      if (name !== "Table") return HOLDS_TABLES.has(name);
      const table = node.from <= to && from <= node.to ? tableOf(state, node) : null;
      if (table) tables.push(table);
      return false;
    },
  });
  return tables;
}

/**
 * The part of `cell` drawn as its text: the cell without the spaces that pad it; for a cell of
 * spaces alone, the one place the caret has in it (`caretSpot`).
 */
export function contentOf(state: EditorState, cell: Range): Range {
  const text = state.sliceDoc(cell.from, cell.to);
  const kept = text.trim();
  if (!kept) {
    const spot = Math.min(cell.from + 1, cell.to);
    return { from: spot, to: spot };
  }
  const from = cell.from + text.indexOf(kept);
  return { from, to: from + kept.length };
}

/**
 * Where `pos` is in a table: the table, its row there and that row's index (null and -1 on the
 * delimiter row), and the index of the cell `pos` is in, -1 on a row's edge or the delimiter
 * row. Null outside tables.
 */
export function cellAt(state: EditorState, pos: number) {
  for (const table of tablesIn(state, pos, pos, true)) {
    const index = table.rows.findIndex(({ line }) => line.from <= pos && pos <= line.to);
    const row = table.rows[index];
    // Of a table's lines, only the delimiter row is no row.
    if (!row) return { table, row: null, index: -1, cell: -1 };
    const cell = row.cells.findIndex((range) => range.from <= pos && pos <= range.to);
    return { table, row, index, cell };
  }
  return null;
}

/** A place in a table's cell: `cellAt`'s, with a row and a cell. */
export type InCell = { table: Table; row: Row; index: number; cell: number; range: Range };

/**
 * The cell the main selection is in, both its ends: null outside a table's cells, across cells,
 * and with several selections.
 */
export function selectedCell(state: EditorState): InCell | null {
  const { main } = state.selection;
  if (state.selection.ranges.length > 1) return null;
  const at = cellAt(state, main.head);
  const range = at?.row?.cells[at.cell];
  if (!at?.row || !range) return null;
  if (main.anchor < range.from || main.anchor > range.to) return null;
  return { table: at.table, row: at.row, index: at.index, cell: at.cell, range };
}
