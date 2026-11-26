import { ensureSyntaxTree } from "@codemirror/language";
import { Prec, type EditorState, type Extension } from "@codemirror/state";
import { keymap, type Command } from "@codemirror/view";

/** How long a key may wait for the parser to reach the caret, in ms. */
const PARSE_BUDGET_MS = 50;

/**
 * The markup that starts a line of a list or quote: quote markers, then an optional list marker
 * (`-`, `*`, `+`, `1.` or `1)`, and a task box) with the space after it.
 */
const LINE_START =
  /^((?:\s*>[ \t]?)*)(?:([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]+)?)?/;

type LineStart = { quote: string; list: string | null; next: string | null };

/** The quote and list markup at the start of `text`, and the markup the next line takes. */
function lineStart(text: string): LineStart {
  const match = LINE_START.exec(text);
  const quote = match?.[1] ?? "";
  if (!match || match[0] === quote) return { quote, list: null, next: null };
  const [, , indent = "", bullet, number, delimiter, space = "", task] = match;
  const marker = bullet ?? `${Number(number) + 1}${delimiter ?? "."}`;
  return {
    quote,
    list: match[0].slice(quote.length),
    next: `${quote}${indent}${marker}${space}${task ? "[ ] " : ""}`,
  };
}

/** The names of the syntax nodes around `pos`, innermost first. */
function nodesAt(state: EditorState, pos: number, side: -1 | 1): string[] {
  const names: string[] = [];
  const tree = ensureSyntaxTree(state, pos, PARSE_BUDGET_MS);
  for (let node = tree?.resolveInner(pos, side) ?? null; node; node = node.parent) {
    names.push(node.name);
  }
  return names;
}

/** The caret's line and its markup, when the caret is past that markup and outside code. */
function caretLine(state: EditorState) {
  const { main } = state.selection;
  if (state.readOnly || state.selection.ranges.length > 1 || !main.empty) return null;
  const line = state.doc.lineAt(main.head);
  const found = lineStart(line.text);
  // `- - -` reads as a list marker but is a thematic break: the parser decides.
  const listAt = line.from + found.quote.length + (found.list?.search(/\S/) ?? 0);
  const isList = found.list !== null && nodesAt(state, listAt, 1).includes("ListItem");
  const start = isList ? found : { ...found, list: null, next: null };
  const markupEnd = line.from + start.quote.length + (start.list?.length ?? 0);
  if (markupEnd === line.from || main.head < markupEnd) return null;
  // In a code block, `-` and `>` are just characters.
  const names = nodesAt(state, main.head, -1);
  if (names.includes("FencedCode") || names.includes("CodeBlock")) return null;
  return { head: main.head, line, start, markupEnd };
}

/**
 * Enter in a list item or quote: continues it on the next line, numbering ordered items. In an
 * empty item it ends the list instead, as chat apps do.
 */
export const continueList: Command = ({ state, dispatch }) => {
  const caret = caretLine(state);
  if (!caret) return false;
  const { head, line, start, markupEnd } = caret;
  const empty = line.to === markupEnd;
  if (empty && start.list !== null) {
    dispatch(
      state.update({
        changes: { from: line.from + start.quote.length, to: line.to },
        userEvent: "delete",
      }),
    );
    return true;
  }
  // An empty quote line ends the quote: Enter there is a plain new line.
  if (empty) return false;
  const insert = `\n${start.next ?? start.quote}`;
  dispatch(
    state.update({
      changes: { from: head, insert },
      selection: { anchor: head + insert.length },
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};

/** Backspace right after a list marker: removes the marker, keeping the item's text. */
export const removeListMarker: Command = ({ state, dispatch }) => {
  const caret = caretLine(state);
  if (!caret?.start.list || caret.head !== caret.markupEnd) return false;
  const from = caret.line.from + caret.start.quote.length;
  dispatch(state.update({ changes: { from, to: caret.markupEnd }, userEvent: "delete" }));
  return true;
};

/**
 * Enter at the end of a line that opens an unclosed code block (` ``` ` or `~~~`, also in a list
 * item or quote): closes it, with the caret on a new line inside.
 */
export const closeCodeBlock: Command = ({ state, dispatch }) => {
  const { main } = state.selection;
  if (state.readOnly || state.selection.ranges.length > 1 || !main.empty) return false;
  const line = state.doc.lineAt(main.head);
  if (main.head !== line.to) return false;

  const tree = ensureSyntaxTree(state, line.to, PARSE_BUDGET_MS);
  for (let node = tree?.resolveInner(line.to, -1) ?? null; node; node = node.parent) {
    if (node.name !== "FencedCode") continue;
    const marks = node.getChildren("CodeMark");
    const opening = marks[0];
    if (!opening || marks.length > 1 || state.doc.lineAt(opening.from).number !== line.number) {
      return false;
    }
    // The block's lines keep the opening line's quote markers and indent, list markers as spaces.
    const before = state.doc.sliceString(line.from, opening.from);
    const prefix = before.replace(/[^\t>]/g, " ");
    const fence = state.doc.sliceString(opening.from, opening.to);
    // A block that ends the text gets a line after it, to go on writing below the code.
    const after = line.to === state.doc.length ? "\n" : "";
    dispatch(
      state.update({
        changes: { from: main.head, insert: `\n${prefix}\n${prefix}${fence}${after}` },
        selection: { anchor: main.head + 1 + prefix.length },
        scrollIntoView: true,
        userEvent: "input",
      }),
    );
    return true;
  }
  return false;
};

/** Enter and Backspace that work with Markdown: close code blocks, continue and end lists. */
export const markdownKeys: Extension = Prec.high(
  keymap.of([
    { key: "Enter", run: closeCodeBlock },
    { key: "Enter", run: continueList },
    { key: "Backspace", run: removeListMarker },
  ]),
);
