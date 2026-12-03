import { EditorSelection, EditorState, Prec, Transaction, type Extension } from "@codemirror/state";
import { EditorView, keymap, type Command } from "@codemirror/view";
import {
  blockGaps,
  codeLines,
  drawn,
  GAP_CLASS,
  hiddenFences,
  tuckedBlocks,
} from "./code-block-drawing";
import type { TuckedBlock } from "./code-block-syntax";

/**
 * Keeps a tucked block whole. An edit made at a caret (a key, a moved line, the browser's own
 * input) that would change its fences or the line breaks beside them is canceled, caret move and
 * all. An edit of a selection that takes one fence takes the other too, so the code left becomes
 * text instead of swallowing what follows. Deleting a line and text from elsewhere go through.
 */
const keepFences = EditorState.transactionFilter.of((tr) => {
  const { doc, selection } = tr.startState;
  if (!tr.docChanged || !tr.annotation(Transaction.userEvent)) return tr;
  const blocks = tuckedBlocks(tr.startState);
  const changed: (readonly [number, number])[] = [];
  tr.changes.iterChangedRanges((from, to) => changed.push([from, to]));

  if (selection.ranges.some((r) => !r.empty)) {
    const covered = (start: number, end: number) =>
      changed.some(([from, to]) => from <= start && to >= end);
    const rest = blocks.flatMap((block) => {
      const [open, close] = hiddenFences(block);
      const takesOpen = covered(...open);
      if (takesOpen === covered(...close)) return [];
      const [from, to] = takesOpen ? close : open;
      return [{ from: tr.changes.mapPos(from, 1), to: tr.changes.mapPos(to, -1) }];
    });
    return rest.length > 0 ? [tr, { changes: rest, sequential: true }] : tr;
  }

  if (tr.isUserEvent("delete.line")) return tr;
  const fences = blocks.flatMap((block) => [
    [Math.max(0, block.open.line.from - 1), block.from] as const,
    [block.to, Math.min(doc.length, block.close.line.to + 1)] as const,
  ]);
  const touches = changed.some(([from, to]) =>
    fences.some(([start, end]) =>
      from === to ? start < from && from < end : from < end && to > start,
    ),
  );
  return touches ? {} : tr;
});

/**
 * A caret moved onto a hidden fence's outer edge goes on past it, as if the fence weren't there:
 * a key that steps out from the code's first or last character leaves the block, and any other
 * move, a click included, puts the caret in the code. A selection from inside the code stops at
 * its edge, so it can't take a fence no one sees.
 */
const caretPastFences = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged || !tr.selection) return tr;
  const blocks = tuckedBlocks(tr.startState);
  if (blocks.length === 0) return tr;
  const { doc } = tr.startState;
  const pointer = tr.isUserEvent("select.pointer");
  const before = tr.startState.selection;
  const after = tr.newSelection;
  const ranges = after.ranges.map((range, i) => {
    const was = (before.ranges[i] ?? before.main).head;
    if (!range.empty) {
      const block = blocks.find((b) => b.from <= range.anchor && range.anchor <= b.to);
      if (range.head === block?.open.line.from)
        return EditorSelection.range(range.anchor, block.from);
      if (range.head === block?.close.line.to) return EditorSelection.range(range.anchor, block.to);
      return range;
    }
    for (const block of blocks) {
      if (range.head === block.open.line.from) {
        const out = !pointer && was === block.from && block.open.line.from > 0;
        return EditorSelection.cursor(out ? block.open.line.from - 1 : block.from);
      }
      if (range.head === block.close.line.to) {
        const out = !pointer && was === block.to && block.close.line.to < doc.length;
        return EditorSelection.cursor(out ? block.close.line.to + 1 : block.to);
      }
    }
    return range;
  });
  if (ranges.every((range, i) => range === after.ranges[i])) return tr;
  return [tr, { selection: EditorSelection.create(ranges, after.mainIndex), sequential: true }];
});

const caret = (state: EditorState) => {
  const { main } = state.selection;
  return state.readOnly || state.selection.ranges.length > 1 || !main.empty ? null : main.head;
};

/** Removes `block`, fences and all, leaving the caret where it was. */
function removeBlock(state: EditorState, block: TuckedBlock) {
  const from = block.open.line.from;
  return state.update({
    changes: { from, to: block.close.line.to },
    selection: { anchor: from },
    filter: false,
    userEvent: "delete",
  });
}

/**
 * Backspace at the start of a code block: removes the block once its code is gone, and otherwise
 * does nothing. Just after a block, it moves into the block, taking an empty line with it unless
 * that line is the last, the way out below.
 */
export const backspaceAtBlock: Command = ({ state, dispatch }) => {
  const head = caret(state);
  if (head === null) return false;
  const inside = tuckedBlocks(state).find((b) => b.from === head);
  if (inside) {
    if (inside.from === inside.to) dispatch(removeBlock(state, inside));
    return true;
  }
  const after = tuckedBlocks(state).find((b) => b.close.line.to + 1 === head);
  if (!after) return false;
  const line = state.doc.lineAt(head);
  const dropLine = line.length === 0 && line.number < state.doc.lines;
  dispatch(
    state.update({
      changes: dropLine ? { from: after.close.line.to, to: head } : [],
      selection: { anchor: after.to },
      filter: false,
      userEvent: dropLine ? "delete" : "select",
    }),
  );
  return true;
};

/** Delete at the end of a code block, and just before one, mirrors Backspace at its start. */
export const deleteAtBlock: Command = ({ state, dispatch }) => {
  const head = caret(state);
  if (head === null) return false;
  const inside = tuckedBlocks(state).find((b) => b.to === head);
  if (inside) {
    if (inside.from === inside.to) dispatch(removeBlock(state, inside));
    return true;
  }
  const before = tuckedBlocks(state).find((b) => b.open.line.from - 1 === head);
  if (!before) return false;
  const dropLine = state.doc.lineAt(head).length === 0;
  dispatch(
    state.update({
      changes: dropLine ? { from: head, to: head + 1 } : [],
      selection: { anchor: before.from - (dropLine ? 1 : 0) },
      filter: false,
      userEvent: dropLine ? "delete" : "select",
    }),
  );
  return true;
};

/**
 * Home and End on a code block's first and last lines stop at the code's edges, where they would
 * go on to a hidden fence; on a wrapped line's other rows they move as usual.
 */
const toCodeEdge =
  (forward: boolean): Command =>
  (view) => {
    const { state } = view;
    const head = caret(state);
    if (head === null) return false;
    const line = state.doc.lineAt(head);
    const block = tuckedBlocks(state).find((b) =>
      forward ? line.to === b.to && head >= b.from : line.from === b.from && head <= b.to,
    );
    if (!block) return false;
    const target = view.moveToLineBoundary(EditorSelection.cursor(head), forward).head;
    const edge = forward ? block.to : block.from;
    if (forward ? target < edge : target > edge) return false;
    if (edge !== head) view.dispatch({ selection: { anchor: edge }, userEvent: "select" });
    return true;
  };

/** Select all inside a code block selects its code; pressed again, the whole text. */
export const selectCode: Command = ({ state, dispatch }) => {
  const { main } = state.selection;
  const block = tuckedBlocks(state).find((b) => b.from <= main.from && main.to <= b.to);
  if (!block || (main.from === block.from && main.to === block.to)) return false;
  dispatch(
    state.update({ selection: { anchor: block.from, head: block.to }, userEvent: "select" }),
  );
  return true;
};

/**
 * Adds an empty line at `at`, the start of a block's fence line or the end of the text, and puts
 * the caret on it.
 */
function addLine(view: EditorView, at: number) {
  const atLineStart = view.state.doc.lineAt(at).from === at;
  view.dispatch({
    changes: { from: at, insert: "\n" },
    selection: { anchor: atLineStart ? at : at + 1 },
    // It leaves the fence beside it whole, which `keepFences` can't tell from this near.
    filter: false,
    scrollIntoView: true,
    userEvent: "input",
  });
}

/** Where a line can be added below `block` (`forward`) or above it, where it has none. */
function missingLine(state: EditorState, block: TuckedBlock, forward: boolean) {
  if (forward && block.close.line.to === state.doc.length) return state.doc.length;
  const start = forward ? block.close.line.to + 1 : block.open.line.from;
  return blockGaps(state).includes(start) ? start : null;
}

/**
 * An arrow key out of a code block where there is no line to go to, at the start or end of the
 * text or next to another block, adds one.
 */
const leaveBlock =
  (forward: boolean): Command =>
  (view) => {
    const { state } = view;
    const head = caret(state);
    if (head === null) return false;
    const block = tuckedBlocks(state).find((b) => b.from <= head && head <= b.to);
    const at = block ? missingLine(state, block, forward) : null;
    if (!block || at === null) return false;
    // A long line wraps: the key moves within the code until it reaches the edge.
    const next = view.moveVertically(state.selection.main, forward).head;
    if (block.from <= next && next <= block.to && next !== head) return false;
    addLine(view, at);
    return true;
  };

/** Where a click adds a line: in a gap's room, or below a code block that ends the text. */
function lineClicked(event: MouseEvent, view: EditorView) {
  const room = event.target instanceof Element && event.target.closest(`.${GAP_CLASS}`);
  if (room) return view.posAtDOM(room);
  const last = tuckedBlocks(view.state).at(-1);
  if (last?.close.line.to !== view.state.doc.length) return null;
  const box = view.domAtPos(last.to).node;
  const element = box instanceof Element ? box : box.parentElement;
  const bottom = element?.closest(".cm-line")?.getBoundingClientRect().bottom;
  return bottom !== undefined && event.clientY > bottom ? view.state.doc.length : null;
}

/** A click where a code block leaves no line for the caret adds one, as phones have no arrows. */
const clickWhereNoLine = EditorView.domEventHandlers({
  mousedown: (event, view) => {
    if (event.button !== 0 || event.shiftKey || view.state.readOnly) return false;
    const at = lineClicked(event, view);
    if (at === null) return false;
    event.preventDefault();
    addLine(view, at);
    view.focus();
    return true;
  },
});

/** Fenced code blocks drawn as boxes, with their fences hidden and kept whole. */
export const codeBlockView: Extension = [
  drawn,
  codeLines,
  keepFences,
  caretPastFences,
  clickWhereNoLine,
  Prec.high(
    keymap.of([
      { key: "Backspace", run: backspaceAtBlock },
      { key: "Delete", run: deleteAtBlock },
      { key: "Mod-a", run: selectCode },
      { key: "ArrowDown", run: leaveBlock(true) },
      { key: "ArrowUp", run: leaveBlock(false) },
      // `mac` would replace `key` on a Mac, where Home and End move to line edges as well.
      { key: "Home", run: toCodeEdge(false) },
      { mac: "Mod-ArrowLeft", run: toCodeEdge(false) },
      { key: "End", run: toCodeEdge(true) },
      { mac: "Mod-ArrowRight", run: toCodeEdge(true) },
    ]),
  ),
];
