import type { Command } from "@codemirror/view";
import { delimiterCell, MIN_COLUMN_WIDTH, rowText } from "./table-format.ts";
import { cellAt } from "./table-rows.ts";

const EMPTY_CELLS = [" ".repeat(MIN_COLUMN_WIDTH), " ".repeat(MIN_COLUMN_WIDTH)];
const DASHES = EMPTY_CELLS.map(() => delimiterCell(null, MIN_COLUMN_WIDTH));

/** A table of two columns with an empty header and one empty row. */
export const EMPTY_TABLE = [rowText(EMPTY_CELLS), rowText(DASHES), rowText(EMPTY_CELLS)].join("\n");

/**
 * Inserts an empty table (`EMPTY_TABLE`), as Obsidian's "Insert table": on a blank line, in its
 * place, after a line break; else under the main selection's last line, a blank line between.
 * The caret goes to its first cell. False in a table and in read-only text.
 */
export const insertTable: Command = ({ state, dispatch }) => {
  const { main } = state.selection;
  if (state.readOnly || cellAt(state, main.from) || cellAt(state, main.to)) return false;
  const line = state.doc.lineAt(main.to);
  const before = line.text.trim() ? "\n\n" : "\n";
  dispatch(
    state.update({
      changes: { from: line.to, insert: `${before}${EMPTY_TABLE}\n` },
      // Past the first pipe and the space after it.
      selection: { anchor: line.to + before.length + 2 },
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};
