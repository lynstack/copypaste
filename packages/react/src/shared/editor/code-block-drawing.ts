import { syntaxTree } from "@codemirror/language";
import {
  type EditorState,
  StateField,
  type Line,
  type Range,
  type SelectionRange,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { codeBlocks, type CodeBlock, type TuckedBlock } from "./code-block-syntax";

/** Whether a caret, not a selection passing over it, is on `line`. */
const onLine = (ranges: readonly SelectionRange[], line: Line) =>
  ranges.some((r) => r.empty && line.from <= r.head && r.head <= line.to);

/**
 * Whether each fence shows: a tucked block's never do; any other fence shows while the caret is
 * on its line. A caret on a tuckable block's fence line, where only typing the fence puts it,
 * keeps the block untucked, so the caret is never inside a hidden fence.
 */
function fencesShown(block: CodeBlock, ranges: readonly SelectionRange[]) {
  const open = onLine(ranges, block.open.line);
  const close = block.close !== null && onLine(ranges, block.close.line);
  return { tucked: block.tuckable && !open && !close, open, close };
}

const hidden = Decoration.replace({});
const lineStyles = new Map<string, Decoration>();
/** A code line's style; the first and last lines of a block are its top and bottom edges. */
function codeLine(first: boolean, last: boolean) {
  const key = `${+first}${+last}`;
  let style = lineStyles.get(key);
  if (!style) {
    const edges = `${first ? " cm-md-block-start" : ""}${last ? " cm-md-block-end" : ""}`;
    style = Decoration.line({ class: `cm-md-block${edges}` });
    lineStyles.set(key, style);
  }
  return style;
}

/** The class of the room left for a line where a block has none above it. */
export const GAP_CLASS = "cm-md-gap";

/**
 * A line's room above a tucked block with no line there to put the caret on: the text's first
 * block, or one right after another. A tap in it adds the line (`codeBlockView`), as an editor's
 * gap cursor does, so a phone, with no arrow keys, can write there.
 */
class Gap extends WidgetType {
  override eq() {
    return true;
  }

  toDOM() {
    const gap = document.createElement("div");
    gap.className = GAP_CLASS;
    gap.setAttribute("aria-hidden", "true");
    // As tall as the empty line a tap adds, so the text doesn't move.
    gap.appendChild(document.createElement("br"));
    return gap;
  }

  // The editor's own handlers take a tap in it, so `codeBlockView` can add the line.
  override ignoreEvent() {
    return false;
  }
}
const gap = Decoration.widget({ widget: new Gap(), block: true, side: -1 });

/** A block as drawn: from the start of its first line to a point in its last. */
type Box = { from: number; to: number; tucked: boolean };

type Drawn = {
  blocks: CodeBlock[];
  tucked: TuckedBlock[];
  /** Where a tucked block starts with no line above it to put the caret on. */
  gaps: number[];
  boxes: Box[];
  /** Which fences show, to redraw only when that changes. */
  shown: string;
  /** The hidden fences and the gaps, which change the lines, so a view plugin can't draw them. */
  decorations: DecorationSet;
  /** The hidden fences alone, which the caret skips. */
  hidden: DecorationSet;
};

function draw(state: EditorState, blocks: CodeBlock[], previous?: Drawn): Drawn {
  const { ranges } = state.selection;
  const fences = blocks.map((block) => fencesShown(block, ranges));
  const shown = fences.map((f) => `${+f.tucked}${+f.open}${+f.close}`).join();
  if (previous?.blocks === blocks && previous.shown === shown) return previous;

  const decorations: Range<Decoration>[] = [];
  const hiddenRanges: Range<Decoration>[] = [];
  const tucked: TuckedBlock[] = [];
  const gaps: number[] = [];
  const boxes: Box[] = [];
  blocks.forEach((block, i) => {
    // A fence with none to close it becomes a block only once closed, as Enter after it does. In
    // a list item or quote the parser runs it to the item's end, which isn't drawn as code either.
    if (!block.close) return;
    const show = fences[i] ?? { tucked: false, open: true, close: true };
    const start = block.open.line.from;
    if (show.tucked) {
      boxes.push({ from: start, to: block.to, tucked: true });
      if (start === 0 || tucked.at(-1)?.close.line.to === start - 1) {
        gaps.push(start);
        decorations.push(gap.range(start));
      }
      tucked.push({ ...block, close: block.close });
      // Each fence's whole line goes, with the line break between it and the code.
      hiddenRanges.push(hidden.range(start, block.from));
      hiddenRanges.push(hidden.range(block.to, block.close.line.to));
      return;
    }
    boxes.push({ from: start, to: block.close.line.to, tucked: false });
    if (!show.open && block.open.line.to > block.open.from) {
      hiddenRanges.push(hidden.range(block.open.from, block.open.line.to));
    }
    if (!show.close && block.close.line.to > block.close.from) {
      hiddenRanges.push(hidden.range(block.close.from, block.close.line.to));
    }
  });
  return {
    blocks,
    tucked,
    gaps,
    boxes,
    shown,
    decorations: Decoration.set([...decorations, ...hiddenRanges], true),
    hidden: Decoration.set(hiddenRanges, true),
  };
}

// Hiding a line break takes a state field: a view plugin can't.
export const drawn = StateField.define<Drawn>({
  create: (state) => draw(state, codeBlocks(state)),
  update: (value, tr) => {
    const reparsed = tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state);
    if (!reparsed && !tr.selection) return value;
    return draw(tr.state, reparsed ? codeBlocks(tr.state) : value.blocks, value);
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).hidden),
  ],
});

/** The code lines' styles in view, so a key in a long text restyles a screenful, not each line. */
function codeLinesInView(view: EditorView): DecorationSet {
  const { doc } = view.state;
  const styles: Range<Decoration>[] = [];
  let next = 1;
  for (const visible of view.visibleRanges) {
    for (const box of view.state.field(drawn).boxes) {
      if (box.to < visible.from || box.from > visible.to) continue;
      const first = doc.lineAt(box.from).number;
      const last = doc.lineAt(box.to).number;
      // A tucked block's first code line joins its hidden opening fence's.
      const joined = box.tucked ? first + 1 : null;
      const end = last === joined ? first : last;
      const top = Math.max(first, doc.lineAt(visible.from).number, next);
      const bottom = Math.min(last, doc.lineAt(visible.to).number);
      for (let n = top; n <= bottom; n++) {
        if (n !== joined) styles.push(codeLine(n === first, n === end).range(doc.line(n).from));
      }
      next = Math.max(next, bottom + 1);
    }
  }
  return Decoration.set(styles);
}

/**
 * Line styles, not a wrapper around the lines: CodeMirror measures line heights from the lines
 * themselves, so a wrapper's margin or padding would put clicks on the wrong line.
 */
export const codeLines = ViewPlugin.define(
  (view) => ({
    decorations: codeLinesInView(view),
    update(update: ViewUpdate) {
      const redrawn = update.startState.field(drawn) !== update.state.field(drawn);
      if (redrawn || update.viewportChanged) this.decorations = codeLinesInView(update.view);
    },
  }),
  { decorations: (plugin) => plugin.decorations },
);

export const tuckedBlocks = (state: EditorState) => state.field(drawn).tucked;

/** Where a tucked block starts with no line above it to put the caret on, in order. */
export const blockGaps = (state: EditorState) => state.field(drawn).gaps;

/** What a tucked block hides: each fence's line with the line break between it and the code. */
export const hiddenFences = (block: TuckedBlock) =>
  [
    [block.open.line.from, block.from],
    [block.to, block.close.line.to],
  ] as const;
