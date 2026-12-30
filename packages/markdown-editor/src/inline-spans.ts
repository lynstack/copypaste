import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

export type InlineFormat = "bold" | "italic" | "strike" | "code";

/** Each inline format's syntax node, and the markup typed on both sides of its text. */
export const INLINE: Record<InlineFormat, { node: string; mark: string }> = {
  bold: { node: "StrongEmphasis", mark: "**" },
  italic: { node: "Emphasis", mark: "*" },
  strike: { node: "Strikethrough", mark: "~~" },
  code: { node: "InlineCode", mark: "`" },
};

/** A span of an inline format: where it starts and ends with its marks, and where its text does. */
export type Span = {
  from: number;
  to: number;
  textFrom: number;
  textTo: number;
};

export type Interval = readonly [number, number];

/** The spans of `format` that overlap or touch `[from, to]`. */
export function spansNear(
  state: EditorState,
  format: InlineFormat,
  from: number,
  to: number,
): Span[] {
  const spans: Span[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== INLINE[format].node) return;
      // A node of this kind starts and ends with its marks.
      const marks = node.node.cursor();
      marks.firstChild();
      const textFrom = marks.to;
      marks.parent();
      marks.lastChild();
      spans.push({
        from: node.from,
        to: node.to,
        textFrom,
        textTo: marks.from,
      });
    },
  });
  return spans;
}

/**
 * The empty pair of `format`'s marks a caret at `pos` sits in, as `**|**`, which Markdown reads
 * as no span; null when it sits in none.
 */
function emptyPairAt(state: EditorState, pos: number, format: InlineFormat): Span | null {
  const { mark } = INLINE[format];
  const from = pos - mark.length;
  const to = pos + mark.length;
  // A longer run of the mark's character is another format's, or more marks than a pair.
  const pair =
    state.sliceDoc(from, pos) === mark &&
    state.sliceDoc(pos, to) === mark &&
    state.sliceDoc(from - 1, from) !== mark[0] &&
    state.sliceDoc(to, to + 1) !== mark[0];
  return pair ? { from, to, textFrom: pos, textTo: pos } : null;
}

/**
 * The span of `format` a caret at `pos` is in or touches, at either edge, or the empty pair it
 * sits in (`emptyPairAt`); null when neither is.
 */
export const spanAround = (state: EditorState, pos: number, format: InlineFormat) =>
  spansNear(state, format, pos, pos)[0] ?? emptyPairAt(state, pos, format);
