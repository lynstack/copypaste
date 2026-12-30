import { syntaxTree } from "@codemirror/language";
import { EditorState, type ChangeSpec } from "@codemirror/state";
import { inCodeBlock } from "./format-ranges.ts";
import { prefixOf } from "./line-formats.ts";
import type { SyntaxNode } from "./list-numbers.ts";

const QUOTE_MARKER = /[ \t]*>[ \t]?/g;

/**
 * What starts each line of the quote `pos` is in: the markers of its line, a space after them. In
 * a code block in a quote too, but not a `>` that is code. Empty outside quotes, before the
 * line's markers, and on a line with none that only goes on with a quote.
 */
function quoteAt(state: EditorState, pos: number): string {
  const line = state.doc.lineAt(pos);
  const { quote } = prefixOf(line.text);
  const markersEnd = line.from + quote.trimEnd().length;
  if (!quote || pos < markersEnd) return "";
  let depth = 0;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(markersEnd, -1);
  for (; node; node = node.parent) if (node.name === "Blockquote") depth++;
  const markers = (quote.match(QUOTE_MARKER) ?? []).slice(0, depth).join("");
  return markers && `${markers.trimEnd()} `;
}

/** How much of `text`, pasted at `pos`, is a list marker the item there has already. */
function markerPasted(state: EditorState, pos: number, text: string): number {
  const line = state.doc.lineAt(pos);
  const { quote, indent, list, box } = prefixOf(line.text);
  const textFrom = line.from + quote.length + indent.length + list.length;
  if (!list || pos !== textFrom || inCodeBlock(state, pos, pos)) return 0;
  const pasted = prefixOf(text);
  if (pasted.quote || !pasted.list) return 0;
  // An item with no box takes the one pasted.
  return pasted.indent.length + pasted.list.length - (box ? 0 : pasted.box.length);
}

/**
 * Keeps what this device pastes in the block it is pasted in, as Obsidian does: in a quote, each
 * line after the first gets the quote's markers (`quoteAt`); right after a list item's marker,
 * a list goes on with that item, its first item's own marker left out (`markerPasted`).
 */
export const pasteInBlocks = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input.paste")) return tr;
  const { startState } = tr;
  const changes: ChangeSpec[] = [];
  tr.changes.iterChanges((from, _to, fromB, _toB, inserted) => {
    const text = inserted.toString();
    const marker = markerPasted(startState, from, text);
    if (marker > 0) changes.push({ from: fromB, to: fromB + marker });
    const quote = quoteAt(startState, from);
    if (!quote) return;
    for (const { index } of text.matchAll(/\n/g)) {
      // A blank line between others has no space after its marker, the last one the caret's.
      const blank = text[index + 1] === "\n";
      changes.push({ from: fromB + index + 1, insert: blank ? quote.trimEnd() : quote });
    }
  }, true);
  if (changes.length === 0) return tr;
  const set = tr.state.changes(changes);
  return [tr, { changes: set, selection: tr.newSelection.map(set, 1), sequential: true }];
});
