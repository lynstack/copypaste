import type { StateCommand } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  FORMAT_COMMANDS,
  setHeading,
  type Format,
  type HeadingLevel,
} from "@copypaste/markdown-editor/format";
import { indentLines, outdentLines } from "@copypaste/markdown-editor/keys";
import { insertTable, tableCommand, type TableCommand } from "@copypaste/markdown-editor/tables";
import type * as Y from "yjs";

/** What a toolbar does to the text besides formatting it. */
export type Edit = "undo" | "redo" | "indent" | "outdent";

/**
 * What a toolbar or a menu asks of the editor: a format turned on or off, a heading set to a
 * level (0 for none), an edit, a table inserted, or a command on the table the caret is in.
 */
export type EditorCommand =
  | { format: Format }
  | { heading: HeadingLevel }
  | { edit: Edit }
  | { insert: "table" }
  | { table: TableCommand };

/** Each edit's key, as a keymap names it, `Mod` being Cmd on Apple devices and Ctrl elsewhere. */
export const EDIT_KEYS: Record<Edit, string> = {
  undo: "Mod-z",
  redo: "Mod-Shift-z",
  indent: "Tab",
  outdent: "Shift-Tab",
};

/** The edits that work on the selections' lines, each as its key does. */
const LINE_EDITS: Record<Exclude<Edit, "undo" | "redo">, StateCommand> = {
  indent: indentLines,
  outdent: outdentLines,
};

/**
 * Runs `command` on `view`'s text. Undo and redo are `undoManager`'s, of this editor's own edits,
 * and leave read-only text alone, as their keys do.
 */
export function runCommand(view: EditorView, command: EditorCommand, undoManager: Y.UndoManager) {
  if ("format" in command) FORMAT_COMMANDS[command.format](view);
  else if ("heading" in command) setHeading(command.heading)(view);
  else if ("insert" in command) insertTable(view);
  else if ("table" in command) tableCommand(command.table)(view);
  else if (command.edit === "undo" || command.edit === "redo") {
    if (!view.state.readOnly) undoManager[command.edit]();
  } else LINE_EDITS[command.edit](view);
}
