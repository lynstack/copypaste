import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Line } from "@codemirror/state";
import { UNCLOSED_FENCE } from "./unclosed-fence";

/** Nodes a fenced code block can sit in. */
const CONTAINERS = new Set([
  "Document",
  "BulletList",
  "OrderedList",
  "ListItem",
  "Blockquote",
  UNCLOSED_FENCE,
]);

/** A fence's line, and where the fence starts on it; it runs to the line's end. */
type Fence = { line: Line; from: number };

/**
 * A fenced code block. It can be tucked when it is closed, both fences stand alone on their lines
 * (indent aside) and at least one line of code lies between: its fences then hide for good.
 */
export type CodeBlock = {
  open: Fence;
  close: Fence | null;
  /** The code: from the start of its first line to the end of its last. */
  from: number;
  to: number;
  tuckable: boolean;
};

/** A block tucked away: its fences hidden for good, its code drawn as a box. */
export type TuckedBlock = CodeBlock & { close: Fence };

const alone = (state: EditorState, fence: Fence) =>
  state.sliceDoc(fence.line.from, fence.from).trim() === "";

/** The fenced code blocks in the parsed part of the text, in order. */
export function codeBlocks(state: EditorState): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== "FencedCode") return CONTAINERS.has(node.name);
      const [openMark, closeMark] = node.node.getChildren("CodeMark");
      if (!openMark) return false;
      const fence = (mark: { from: number }) => ({
        line: state.doc.lineAt(mark.from),
        from: mark.from,
      });
      const open = fence(openMark);
      const close = closeMark ? fence(closeMark) : null;
      const from = Math.min(open.line.to + 1, node.to);
      const to = close ? close.line.from - 1 : node.to;
      const tuckable =
        close !== null &&
        close.line.number > open.line.number + 1 &&
        alone(state, open) &&
        alone(state, close);
      blocks.push({ open, close, from, to, tuckable });
      return false;
    },
  });
  return blocks;
}
