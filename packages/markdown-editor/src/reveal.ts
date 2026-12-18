import { Facet, type EditorState } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";

/**
 * When an element's syntax shows: where the selection touches it (Obsidian's Live Preview),
 * always (its Source mode) or never (its Reading view).
 */
export type SyntaxShown = "touched" | "always" | "never";

/** When syntax shows in an editor: where the selection touches it, unless the editor says. */
export const syntaxShown = Facet.define<SyntaxShown, SyntaxShown>({
  combine: (values) => values[0] ?? "touched",
});

/**
 * Whether `state` shows the syntax of an element spanning `[from, to]`: always or never where
 * the editor says so (`syntaxShown`); else while a caret or a range of the selection overlaps
 * the element or touches either of its edges, as Obsidian's Live Preview shows it.
 */
export function revealed(state: EditorState, from: number, to: number): boolean {
  const shown = state.facet(syntaxShown);
  if (shown !== "touched") return shown === "always";
  return state.selection.ranges.some((range) => range.from <= to && range.to >= from);
}

/** Whether `update` may have changed what `revealed` says: the selection, or `syntaxShown`. */
export const revealChanged = (update: ViewUpdate) =>
  update.selectionSet || update.startState.facet(syntaxShown) !== update.state.facet(syntaxShown);
