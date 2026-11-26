import { EditorState } from "@codemirror/state";
import { replaceUnstorableText, isStorableText } from "@copypaste/core/text-size";

/**
 * Turns each character no clip can store (`isStorableText`) that the person types, pastes or drops
 * into U+FFFD, which shows where it was, so the text can always be saved. A change made
 * elsewhere is left as it came: the shared text holds it already.
 */
export const storableInput = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input")) return tr;
  const fixes: { from: number; to: number; insert: string }[] = [];
  tr.changes.iterChanges((_fromA, _toA, fromB, toB, inserted) => {
    const text = inserted.toString();
    if (!isStorableText(text))
      fixes.push({ from: fromB, to: toB, insert: replaceUnstorableText(text) });
  });
  // Positions after the input: `replaceUnstorableText` keeps each insert's length, and so the
  // selection.
  return fixes.length === 0 ? tr : [tr, { changes: fixes, sequential: true }];
});
