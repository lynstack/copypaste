import { syntaxTree } from "@codemirror/language";
import type { EditorState, Range as Decorated } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { revealChanged, revealed } from "./reveal.ts";
import { alignOf, contentOf, tablesIn, type Align, type Row, type Table } from "./table-rows.ts";
import { selectedTable } from "./table-selection.ts";

const hidden = Decoration.replace({});
const dividerLine = Decoration.line({ class: "cm-md-table-divider" });
const typedDivider = Decoration.mark({ class: "cm-md-table-typed" });

/**
 * The box of a cell of `column`, its text lined up as `align` says. It holds what is drawn at its
 * ends too: another device's caret at its start, and what is hidden up to its end. It names its
 * column because CodeMirror makes one box of two alike side by side around an IME's composition.
 */
const cellBox = (column: number, align: Align) =>
  Decoration.mark({
    class: align ? `cm-md-cell cm-md-cell-${align}` : "cm-md-cell",
    attributes: { "data-column": String(column) },
    inclusive: true,
  });

/**
 * The narrowest a column is drawn, and the widest it is weighed as, in characters; each gets one
 * more of `SLACK`, for text wider than its count of `ch` (bold, capitals).
 */
const MIN_DRAWN = 6;
const MAX_WEIGHED = 60;
const SLACK = 1;

/**
 * The columns every row of `table` is drawn with, as CSS variables: each as wide as its longest
 * text weighs among the others (`--md-columns`, a grid's tracks), and the width they add up to
 * (`--md-width`, in characters, of `--md-column-count` columns). The rows are lines apart, so
 * only what each is told lines their cells up.
 */
function columnsOf(state: EditorState, table: Table): string {
  const count = Math.max(1, ...table.rows.map((row) => row.cells.length));
  const lengths = Array.from({ length: count }, (_, column) =>
    Math.max(
      1,
      ...table.rows.map((row) => {
        const cell = row.cells[column];
        if (!cell) return 0;
        const { from, to } = contentOf(state, cell);
        return to - from;
      }),
    ),
  );
  const weights = lengths.map((length) => Math.min(length, MAX_WEIGHED) + SLACK);
  const tracks = weights.map(
    (weight) =>
      `minmax(calc(${Math.min(weight, MIN_DRAWN + SLACK)}ch + var(--md-cell-pad, 1rem)), ${weight}fr)`,
  );
  const width = weights.reduce((sum, weight) => sum + weight, 0);
  return `--md-columns: ${tracks.join(" ")}; --md-width: ${width}; --md-column-count: ${count}`;
}

/** The line style of `row`: a grid of its table's `columns`. */
function rowLine(table: Table, row: Row, columns: string, selected: boolean) {
  const classes = [
    "cm-md-table-row",
    table.rows[0] === row ? "cm-md-table-head" : "",
    table.rows.at(-1) === row ? "cm-md-table-last" : "",
    selected ? "cm-md-table-selected" : "",
  ];
  return Decoration.line({
    class: classes.filter(Boolean).join(" "),
    attributes: { style: columns },
  });
}

/**
 * Tables drawn as grids, always, as Obsidian's Live Preview draws them: each row's pipes and
 * the spaces that pad its cells hidden, its cells drawn as boxes holding their text (an empty
 * cell's, its spaces; the spaces typed after its text, up to the caret), which is edited in
 * place; the delimiter row not drawn, but while a caret is on it, where it shows as it is being
 * typed. A box runs to where the next one starts, around the hidden pipe between them: a caret at
 * the end of a cell's text, this device's or another's, is drawn beside what is hidden there, and
 * outside every box the grid has no place for it. `cells` are the boxes, apart from the `rest`.
 */
function decorate(view: EditorView): { cells: DecorationSet; rest: DecorationSet } {
  const { state } = view;
  const out: Decorated<Decoration>[] = [];
  const cells: Decorated<Decoration>[] = [];
  const carets = state.selection.ranges.filter((range) => range.empty).map((range) => range.head);
  const hide = (from: number, to: number) => {
    if (from < to) out.push(hidden.range(from, to));
  };
  // A table two of the ranges in view reach is drawn once.
  const tables = new Map(
    view.visibleRanges.flatMap(({ from, to }) =>
      tablesIn(state, from, to).map((table) => [table.from, table] as const),
    ),
  );
  for (const table of tables.values()) {
    const { divider, dividerFrom } = table;
    if (revealed(state, divider.from, divider.to)) {
      out.push(typedDivider.range(dividerFrom, divider.to));
    } else {
      out.push(dividerLine.range(divider.from));
      hide(dividerFrom, divider.to);
    }
    const columns = columnsOf(state, table);
    const selected = state.field(selectedTable, false) === table.from;
    for (const row of table.rows) {
      out.push(rowLine(table, row, columns, selected).range(row.line.from));
      const drawn = row.cells.map((cell) => {
        const text = contentOf(state, cell);
        // An empty cell's box shows its spaces, among which the caret has its place: a caret
        // between two hidden ranges would be drawn at the row's edge.
        const blank = text.from === text.to;
        // A space typed after a cell's text is drawn with it while the caret is after it: a
        // caret in what is hidden has no place, and the browser would type past the pipe.
        const typed = carets.filter((head) => text.to < head && head <= cell.to);
        return blank
          ? { ...cell, blank }
          : { from: text.from, to: Math.max(text.to, ...typed), blank };
      });
      hide(row.from, drawn[0]?.from ?? row.line.to);
      drawn.forEach(({ from, to, blank }, column) => {
        const end = drawn[column + 1]?.from ?? row.line.to;
        cells.push(cellBox(column, blank ? null : alignOf(table, column)).range(from, end));
        hide(to, end);
      });
    }
  }
  return { cells: Decoration.set(cells, true), rest: Decoration.set(out, true) };
}

export const tableDrawing = ViewPlugin.fromClass(
  class {
    drawn: ReturnType<typeof decorate>;

    constructor(view: EditorView) {
      this.drawn = decorate(view);
    }

    update(update: ViewUpdate) {
      const reparsed = syntaxTree(update.startState) !== syntaxTree(update.state);
      const selected =
        update.startState.field(selectedTable, false) !== update.state.field(selectedTable, false);
      const moved = update.docChanged || revealChanged(update) || update.viewportChanged;
      if (moved || reparsed || selected) this.drawn = decorate(update.view);
    }
  },
  {
    decorations: (plugin) => plugin.drawn.rest,
    // A cell's box wraps the spans of its text (formats, another device's caret), instead of
    // being cut at their edges into several of the grid's columns.
    provide: (plugin) =>
      EditorView.outerDecorations.of((view) => view.plugin(plugin)?.drawn.cells ?? Decoration.none),
  },
);
