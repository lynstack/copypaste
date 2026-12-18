import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { yUndoManagerKeymap } from "y-codemirror.next";

/**
 * Undo and redo that leave read-only text alone. Yjs's commands change the shared text without
 * asking the editor, so they are stopped before they run, not filtered after.
 */
export const undoKeys = keymap.of(
  yUndoManagerKeymap.map((binding) => ({
    ...binding,
    run: (view: EditorView) => view.state.readOnly || (binding.run?.(view) ?? false),
  })),
);
const HISTORY_INPUTS = new Set(["historyUndo", "historyRedo"]);
export const keepReadOnlyHistory = Prec.highest(
  EditorView.domEventHandlers({
    beforeinput: (event, view) => {
      if (!view.state.readOnly || !HISTORY_INPUTS.has(event.inputType)) return false;
      event.preventDefault();
      return true;
    },
  }),
);
