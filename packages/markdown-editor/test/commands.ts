import {
  EditorSelection,
  EditorState,
  type Extension,
  type SelectionRange,
  type Transaction,
} from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { markdownSyntax } from "../src/markdown-syntax.ts";

/**
 * A state of `text`, with a caret at each `caret` (`|`; `¦` for text with tables, whose pipes
 * are text) and a selection between each `«` and `»`.
 */
export function stateOf(text: string, extensions: Extension = [], caret: "|" | "¦" = "|") {
  const marks = `${caret}«»`;
  const doc = [...text].filter((ch) => !marks.includes(ch)).join("");
  const ranges: SelectionRange[] = [];
  let removed = 0;
  let opened = 0;
  for (const [i, ch] of [...text].entries()) {
    const pos = i - removed;
    if (ch === caret) ranges.push(EditorSelection.cursor(pos));
    if (ch === "«") opened = pos;
    if (ch === "»") ranges.push(EditorSelection.range(opened, pos));
    if (marks.includes(ch)) removed++;
  }
  return EditorState.create({
    doc,
    selection: ranges.length > 0 ? EditorSelection.create(ranges) : undefined,
    extensions: [markdownSyntax, EditorState.allowMultipleSelections.of(true), extensions],
  });
}

/** `state`'s text, with its carets as `caret` and its selections in `« »`. */
export function marked(state: EditorState, caret: "|" | "¦" = "|"): string {
  // Ranges from the last, so each one's positions hold as the later ones' marks go in.
  return state.selection.ranges.reduceRight(
    (text, { from, to, empty }) =>
      empty
        ? `${text.slice(0, from)}${caret}${text.slice(from)}`
        : `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`,
    state.doc.toString(),
  );
}

/** What running a command gave: its text (`marked`), null if it passed, and its transactions. */
export type Ran = { text: string | null; transactions: Transaction[] };

/** Runs `command` on `text` (`stateOf`), with `extensions`. */
export function ran(
  command: Command,
  text: string,
  extensions: Extension = [],
  caret: "|" | "¦" = "|",
): Ran {
  let state = stateOf(text, extensions, caret);
  const transactions: Transaction[] = [];
  const dispatch = (tr: Transaction) => {
    transactions.push(tr);
    state = tr.state;
  };
  // Commands read only `state` and `dispatch` from the view.
  const handled = command({ state, dispatch } as unknown as EditorView);
  return { text: handled ? marked(state, caret) : null, transactions };
}

/** The text after `command` on `text` (`ran`); null if it passed. */
export const run = (command: Command, text: string, extensions: Extension = []) =>
  ran(command, text, extensions).text;

/** `text` (`stateOf`) after `pasted` replaces its selections, as a paste does. */
export function paste(
  text: string,
  pasted: string,
  extensions: Extension,
  caret: "|" | "¦" = "|",
): string {
  const state = stateOf(text, extensions, caret);
  const spec = { userEvent: "input.paste", scrollIntoView: true };
  return marked(state.update(state.replaceSelection(pasted), spec).state, caret);
}
