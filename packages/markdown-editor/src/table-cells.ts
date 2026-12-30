import { EditorSelection, EditorState, Transaction, type ChangeSpec } from "@codemirror/state";
import { asCellText } from "./table-format.ts";
import { pastedInCells } from "./table-paste.ts";
import { cellAt, contentOf, tablesIn, type Range, type Row, type Table } from "./table-rows.ts";

/** Where the caret goes leaving `row` forward (to the next row's first cell) or back. */
export function pastRow(state: EditorState, table: Table, row: Row, forward: boolean): number {
  const n = table.rows.indexOf(row);
  const next = table.rows[forward ? n + 1 : n - 1];
  const cell = forward ? next?.cells[0] : next?.cells.at(-1);
  if (cell) return forward ? contentOf(state, cell).from : contentOf(state, cell).to;
  // Out of the table, to the line before or after it.
  return forward ? Math.min(state.doc.length, row.line.to + 1) : Math.max(0, row.line.from - 1);
}

/**
 * Where a caret that landed outside the text of every cell goes, from `was` (`contentOf` says
 * what a cell's text is). A key that moves it on from the edge of a cell's text takes it to the
 * next cell's text, or past the row's last to the next row's. Else it goes to the text of the
 * cell it is in, at the end nearer to it, as a click in a cell's padding does; from a row's edge,
 * to the row's first or last text, as Home and End do. On the delimiter row, it goes to the row
 * it was moving toward. Null where it stays.
 */
function intoCell(state: EditorState, pos: number, was: number, pointer: boolean): number | null {
  const at = cellAt(state, pos);
  if (!at) return null;
  const { table, row } = at;
  if (!row) {
    const [header, below] = table.rows;
    const cell = was < pos && below ? below.cells[0] : header?.cells.at(-1);
    if (!cell) return null;
    return cell === below?.cells[0] ? contentOf(state, cell).from : contentOf(state, cell).to;
  }
  const texts = row.cells.map((cell) => contentOf(state, cell));
  if (texts.some((text) => text.from <= pos && pos <= text.to)) return null;
  const n = texts.filter((text) => text.to < pos).length;
  const before = texts[n - 1];
  const after = texts[n];
  // The caret is between `before` and `after`, so from an edge of either it moved away from it.
  if (!pointer && before && was === before.to) {
    return after ? after.from : pastRow(state, table, row, true);
  }
  if (!pointer && after && was === after.from) {
    return before ? before.to : pastRow(state, table, row, false);
  }
  const own = texts[at.cell];
  if (own) return pos < own.from ? own.from : own.to;
  return before ? before.to : (after?.from ?? null);
}

/**
 * Keeps a caret moved in a table in its cells' text (`intoCell`): the pipes and the spaces that
 * pad a cell are not drawn, and what is typed is a cell's text.
 */
export const caretInCells = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged || !tr.selection) return tr;
  const { state } = tr;
  const was = tr.startState.selection.main.head;
  const pointer = tr.isUserEvent("select.pointer");
  const ranges = tr.selection.ranges.map((range) => {
    const target = range.empty ? intoCell(state, range.head, was, pointer) : null;
    return target === null ? range : EditorSelection.cursor(target);
  });
  if (ranges.every((range, i) => range === tr.selection?.ranges[i])) return tr;
  return [
    tr,
    { selection: EditorSelection.create(ranges, tr.selection.mainIndex), sequential: true },
  ];
});

/** The parts of `[from, to)` outside every one of `holes`. */
function outside(from: number, to: number, holes: Range[]): Range[] {
  const out: Range[] = [];
  let start = from;
  for (const hole of holes.toSorted((a, b) => a.from - b.from)) {
    if (hole.to <= start || hole.from >= to) continue;
    if (hole.from > start) out.push({ from: start, to: hole.from });
    start = Math.max(start, hole.to);
  }
  if (start < to) out.push({ from: start, to });
  return out;
}

/** What of a row's line is no cell, the line breaks before and after it too. */
function betweenCells({ line, cells }: Row): Range[] {
  const edges = [line.from - 1, ...cells.flatMap((cell) => [cell.from, cell.to]), line.to + 1];
  return edges.flatMap((from, i) => {
    const to = edges[i + 1];
    return i % 2 === 0 && to !== undefined ? [{ from, to }] : [];
  });
}

/**
 * Keeps a table whole while its cells are edited by this device: deleting or typing over a
 * selection that crosses cells takes their text and leaves their pipes, the delimiter row and
 * the rows' lines; text typed or pasted in a row has its line breaks made spaces and its pipes
 * escaped, but cells pasted, which go in cells of their own (`pastedInCells`). A change that
 * takes whole rows and cuts into no other, or stays in the delimiter row,
 * which is edited as typed, goes through, as do changes from elsewhere.
 */
export const keepCells = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent("input") || tr.isUserEvent("delete"))) return tr;
  const pasted = pastedInCells(tr);
  if (pasted) return pasted;
  const { startState } = tr;
  const changes: ChangeSpec[] = [];
  let altered = false;
  const main = startState.selection.main.from;
  /** How much was typed where the main selection starts, which the caret goes after. */
  let typed = 0;
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    const text = inserted.toString();
    const tables = tablesIn(startState, from, to, true);
    const touches = ({ from: start, to: end }: { from: number; to: number }) =>
      start <= to && from <= end;
    const rows = tables.flatMap((table) => table.rows).filter(({ line }) => touches(line));
    const dividers = tables.map((table) => table.divider).filter(touches);
    const lines = [...rows.map((row) => row.line), ...dividers];
    const whole = lines.filter((line) => from <= line.from && to >= line.to);
    const cut = lines.filter((line) => !whole.includes(line) && from < line.to && to > line.from);
    const wholeRows = whole.length > 0 && cut.length === 0;
    if (lines.length === 0 || wholeRows || rows.length === 0) {
      changes.push({ from, to, insert: text });
      return;
    }
    const kept = [
      ...rows.flatMap(betweenCells),
      ...dividers.map((line) => ({ from: line.from, to: line.to + 1 })),
    ];
    const parts = from < to ? outside(from, to, kept) : [];
    const inRow = rows.some(({ line }) => line.from <= from && from <= line.to);
    const insert = inRow ? asCellText(text) : text;
    const less =
      from < to && !(parts.length === 1 && parts[0]?.from === from && parts[0].to === to);
    altered ||= less || insert !== text;
    changes.push(...parts);
    if (insert) changes.push({ from: parts[0]?.from ?? from, insert });
    if (from === main) typed = insert.length;
  }, true);
  if (!altered) return tr;
  const set = startState.changes(changes);
  return {
    changes: set,
    selection: EditorSelection.cursor(set.mapPos(main, -1) + typed),
    effects: tr.effects,
    scrollIntoView: true,
    userEvent: tr.annotation(Transaction.userEvent),
  };
});
