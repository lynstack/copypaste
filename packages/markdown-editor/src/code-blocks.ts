import { syntaxTree } from "@codemirror/language";
import type { EditorState, Range } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { codeBlocks, type CodeBlock } from "./code-block-syntax.ts";
import { CodeFlair, fenceLanguage } from "./code-flair.ts";
import { revealChanged, revealed } from "./reveal.ts";

/** A code block closed by a fence, which alone is drawn as a block. */
type ClosedBlock = CodeBlock & { close: NonNullable<CodeBlock["close"]> };

/**
 * The closed code blocks. A fence none closes stays text, as does what a list item or quote runs
 * it to.
 */
const closedBlocks = (state: EditorState) =>
  codeBlocks(state).filter((block): block is ClosedBlock => block.close !== null);

const hidden = Decoration.replace({});
/** A block's line style; its fences' lines are its top and bottom edges. */
const codeLine = (first: boolean, last: boolean) =>
  Decoration.line({
    class: ["cm-md-block", first && "cm-md-block-start", last && "cm-md-block-end"]
      .filter(Boolean)
      .join(" "),
  });

/**
 * The blocks' lines in view, styled as a box, and their fences' text hidden unless the selection
 * reveals the block, from its opening fence's line to its closing one's: the opening fence's
 * gives way to the block's flair (`CodeFlair`). A fence's line stays, as the box's top or bottom
 * edge, so the caret can always reach it. Only lines in view are
 * styled, so a key in a long block restyles a screenful.
 */
function drawInView(view: EditorView, blocks: readonly ClosedBlock[]): DecorationSet {
  const { doc } = view.state;
  const out: Range<Decoration>[] = [];
  for (const { open, close, from, to } of blocks) {
    const inView = view.visibleRanges.filter(
      (visible) => open.line.from <= visible.to && close.line.to >= visible.from,
    );
    if (inView.length === 0) continue;
    for (const visible of inView) {
      const top = Math.max(open.line.number, doc.lineAt(visible.from).number);
      const bottom = Math.min(close.line.number, doc.lineAt(visible.to).number);
      for (let n = top; n <= bottom; n++) {
        const first = n === open.line.number;
        out.push(codeLine(first, n === close.line.number).range(doc.line(n).from));
      }
    }
    if (revealed(view.state, open.line.from, close.line.to)) continue;
    const language = fenceLanguage(view.state.sliceDoc(open.from, open.line.to));
    const flair = new CodeFlair(language, view.state.sliceDoc(from, to), view.state);
    out.push(
      Decoration.replace({ widget: flair }).range(open.from, open.line.to),
      hidden.range(close.from, close.line.to),
    );
  }
  return Decoration.set(out, true);
}

/** Fenced code blocks drawn as boxes, their fences hidden unless the selection reveals them. */
export const codeBlockView = ViewPlugin.fromClass(
  class {
    blocks: ClosedBlock[];
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.blocks = closedBlocks(view.state);
      this.decorations = drawInView(view, this.blocks);
    }

    update(update: ViewUpdate) {
      const reparsed =
        update.docChanged || syntaxTree(update.startState) !== syntaxTree(update.state);
      if (reparsed) this.blocks = closedBlocks(update.state);
      if (reparsed || revealChanged(update) || update.viewportChanged) {
        this.decorations = drawInView(update.view, this.blocks);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
