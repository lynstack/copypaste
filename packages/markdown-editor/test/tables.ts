import type { EditorState, Extension } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { marked, ran, stateOf } from "./commands.ts";

/** A state of `text`, which may hold tables: a caret at each `¦`, a selection in each `« »`. */
export const tableState = (text: string, extensions: Extension = []) =>
  stateOf(text, extensions, "¦");

/** `state`'s text, with its carets as `¦` and its selections in `« »`. */
export const shown = (state: EditorState) => marked(state, "¦");

/** The text after `command` on `text` (`tableState`, `shown`); null if it passed. */
export const runInTable = (command: Command, text: string, extensions: Extension = []) =>
  ran(command, text, extensions, "¦").text;
