import { syntaxTree } from "@codemirror/language";
import type { EditorState, Range as Decorated } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { revealChanged, revealed } from "./reveal.ts";
import { alignOf, contentOf, tablesIn, type Align, type Row, type Table } from "./table-rows.ts";
import { selectedTable } from "./table-selection.ts";

const hidden = Decoration.replace({});
const dividerLine = Decoration.line({ class: "cm-md-table-divider" });
const typedDivider = Decoration.mark({ class: "cm-md-table-typed" });

/** A cell with nothing between its pipes, drawn so its column keeps its place. */
class EmptyCell extends WidgetType {
  toDOM() {
    const cell = document.createElement("span");
    cell.className = "cm-md-cell";
    return cell;
  }
}
const emptyCell = Decoration.widget({ widget: new EmptyCell(), side: 1 });

/** The style of a cell's text, lined up as its column says. */
const CELLS: Record<NonNullable<Align> | "none", Decoration> = {
  none: Decoration.mark({ class: "cm-md-cell" }),
  left: Decoration.mark({ class: "cm-md-cell cm-md-cell-left" }),
  center: Decoration.mark({ class: "cm-md-cell cm-md-cell-center" }),
  right: Decoration.mark({ class: "cm-md-cell cm-md-cell-right" }),
};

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
 * place; the delimiter row not drawn, but while a caret
 * is on it, where it shows as it is being typed. `cells` are the cells' boxes, apart from the
 * `rest`.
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
      let shown = row.from;
      row.cells.forEach((cell, column) => {
        const text = contentOf(state, cell);
        // An empty cell's box holds its spaces, among which the caret has its place: a caret
        // between two hidden ranges would be drawn at the row's edge.
        const blank = text.from === text.to;
        const { from } = blank ? cell : text;
        // A space typed after a cell's text is drawn with it while the caret is after it: a
        // caret in what is hidden has no place, and the browser would type past the pipe.
        const typed = carets.filter((head) => text.to < head && head <= cell.to);
        const to = blank ? cell.to : Math.max(text.to, ...typed);
        hide(shown, from);
        shown = to;
        if (from === to) out.push(emptyCell.range(from));
        else cells.push(CELLS[(blank ? null : alignOf(table, column)) ?? "none"].range(from, to));
      });
      hide(shown, row.line.to);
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
