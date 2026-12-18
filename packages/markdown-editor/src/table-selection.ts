import { StateEffect, StateField } from "@codemirror/state";

/** Selects the table that starts at the position given, whole; null selects none. */
export const selectTable = StateEffect.define<number | null>();

/**
 * Where the table selected whole starts, as Backspace under a table selects it before a second
 * one deletes it; null while none is. Any edit, and any move of the caret, selects none.
 */
export const selectedTable = StateField.define<number | null>({
  create: () => null,
  update(selected, tr) {
    for (const effect of tr.effects) if (effect.is(selectTable)) return effect.value;
    return tr.docChanged || tr.selection ? null : selected;
  },
});
