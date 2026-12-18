import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Line } from "@codemirror/state";
import { UNCLOSED_FENCE } from "./unclosed-fence.ts";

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

/** A fenced code block, and the fence that closes it unless none does. */
export type CodeBlock = {
  open: Fence;
  close: Fence | null;
  /** The code: from the start of its first line to the end of its last. */
  from: number;
  to: number;
};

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
      const to = close ? Math.max(from, close.line.from - 1) : node.to;
      blocks.push({ open, close, from, to });
      return false;
    },
  });
  return blocks;
}
