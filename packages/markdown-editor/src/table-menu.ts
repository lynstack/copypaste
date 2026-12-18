import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tableCommandsAt } from "./table-commands.ts";
import { cellAt, contentOf } from "./table-rows.ts";

/** Where on the screen a table's menu was asked for, in px from the window's corner. */
export type MenuPoint = { x: number; y: number };

/** The mouse's secondary button, which asks for a menu where it is pressed. */
const SECONDARY_BUTTON = 2;

/**
 * Asks `open` for a table's menu, in place of the browser's own, where one is asked for in a
 * cell of a table that can be edited: a right click or a long press there, which first puts the
 * caret in that cell, or the keyboard's menu key with the caret in a cell, at the caret. The
 * menu's commands are `tableCommandsAt`'s, each run by its `tableCommand`.
 */
export const tableMenu = (open: (at: MenuPoint) => void): Extension =>
  EditorView.domEventHandlers({
    contextmenu(event, view) {
      const point = { x: event.clientX, y: event.clientY };
      const pos = view.posAtCoords(point);
      const at = pos === null ? null : cellAt(view.state, pos);
      const cell = at?.row?.cells[at.cell];
      if (pos !== null && cell) {
        const { main } = view.state.selection;
        const inside = cell.from <= main.from && main.to <= cell.to;
        if (!inside) {
          const text = contentOf(view.state, cell);
          const anchor = Math.min(Math.max(pos, text.from), text.to);
          view.dispatch({ selection: { anchor }, userEvent: "select.pointer" });
        }
      } else if (event.button === SECONDARY_BUTTON) return false;
      if (!tableCommandsAt(view.state)) return false;
      const caret = cell ? null : view.coordsAtPos(view.state.selection.main.head);
      open(caret ? { x: caret.left, y: caret.bottom } : point);
      return true;
    },
  });
