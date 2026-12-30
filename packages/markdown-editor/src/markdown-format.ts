import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { Command, ViewUpdate } from "@codemirror/view";
import { enclosing, formatCommand, inCodeBlock, spanAt } from "./format-ranges.ts";
import { inlineFormatOn, toggleInline } from "./inline-formats.ts";
import {
  lineSpan,
  linesOf,
  prefixOf,
  toggleList,
  toggleQuote,
  toggleTask,
  type HeadingLevel,
} from "./line-formats.ts";
import { lineShiftsAt } from "./markdown-keys.ts";
import { pendingAt } from "./pending-formats.ts";
import { tableCommandsAt } from "./table-commands.ts";

export { HEADING_LEVELS, setHeading, type HeadingLevel } from "./line-formats.ts";

/**
 * The formats a toolbar or a shortcut turns on and off, each by writing its Markdown into the
 * text. A heading isn't one: it is set to a level (`setHeading`).
 */
export const FORMATS = [
  "bold",
  "italic",
  "strike",
  "code",
  "quote",
  "bulletList",
  "orderedList",
  "taskList",
  "link",
  "codeBlock",
] as const;
export type Format = (typeof FORMATS)[number];

/** A link with no text and no address, as the command writes it at a caret. */
const EMPTY_LINK = "[]()";

/**
 * A link, as Obsidian's "Insert Markdown link": a selection becomes the link's text, with the
 * caret in its address's place; a caret gets an empty link, with the caret on its text's place,
 * and inside an empty link removes it.
 */
const insertLink = formatCommand((state) =>
  state.changeByRange((range) => {
    const link = range.empty ? spanAt(state, range, "Link") : null;
    if (link && state.sliceDoc(link.from, link.to) === EMPTY_LINK) {
      return {
        changes: { from: link.from, to: link.to },
        range: EditorSelection.cursor(link.from),
      };
    }
    return {
      changes: [
        { from: range.from, insert: "[" },
        { from: range.to, insert: "]()" },
      ],
      // A selection's caret goes between the parentheses, a caret between the brackets.
      range: EditorSelection.cursor(range.empty ? range.from + 1 : range.to + 3),
    };
  }),
);

/** The quote markers and indent a line inside a block repeats where that block's lines start. */
const CONTAINER = /^[ \t>]*/;

/**
 * Removes the fences of `block`, keeping what its opening fence's line holds before the fence (a
 * list marker, a quote): that line goes on with the code's first line, past the indent and quote
 * markers that line repeats. A block nothing closes has only its opening fence.
 */
function unfence(
  state: EditorState,
  block: NonNullable<ReturnType<typeof enclosing>>,
): ChangeSpec[] {
  const open = state.doc.lineAt(block.from);
  const close = state.doc.lineAt(block.to);
  const fenceAt = block.getChild("CodeMark")?.from ?? block.from;
  const next = open.number < state.doc.lines ? state.doc.line(open.number + 1) : null;
  const before = fenceAt - open.from;
  const repeated = next ? Math.min(before, CONTAINER.exec(next.text)?.[0].length ?? 0) : 0;
  return [
    { from: fenceAt, to: next ? next.from + repeated : open.to },
    // A block nothing closes ends on its opening fence's line.
    ...(close.number > open.number ? [{ from: close.from - 1, to: close.to }] : []),
  ];
}

/**
 * A code block at the main selection, as Obsidian's "Insert code block": removes the fences of
 * the block it is in (`unfence`); else opens an empty block with the caret inside on blank lines,
 * or fences the lines it covers, whole.
 */
const toggleCodeBlock = formatCommand((state): TransactionSpec => {
  const range = state.selection.main;
  const block = enclosing(state, range.from, range.to, "FencedCode");
  if (block) return { changes: unfence(state, block) };
  const [first, last] = lineSpan(state, range);
  if (linesOf(state, range).every(({ blank }) => blank)) {
    return {
      changes: { from: first.from, to: last.to, insert: "```\n\n```" },
      selection: { anchor: first.from + 4 },
    };
  }
  return {
    changes: [
      { from: first.from, insert: "```\n" },
      { from: last.to, insert: "\n```" },
    ],
  };
});

/** Each format's command, as a toolbar's button runs it. */
export const FORMAT_COMMANDS: Record<Format, Command> = {
  bold: toggleInline("bold"),
  italic: toggleInline("italic"),
  strike: toggleInline("strike"),
  code: toggleInline("code"),
  quote: toggleQuote,
  bulletList: toggleList("bulletList"),
  orderedList: toggleList("orderedList"),
  taskList: toggleTask,
  link: insertLink,
  codeBlock: toggleCodeBlock,
};

/**
 * Each format's command, as its shortcut runs it: at the end of an inline format's text it goes
 * on past the format, where the button removes it.
 */
export const FORMAT_KEY_COMMANDS: Record<Format, Command> = {
  ...FORMAT_COMMANDS,
  bold: toggleInline("bold", { stepsOut: true }),
  italic: toggleInline("italic", { stepsOut: true }),
  strike: toggleInline("strike", { stepsOut: true }),
  code: toggleInline("code", { stepsOut: true }),
};

/** The markup of `pos`'s line as a toolbar shows it: null in a code block, where it is code. */
function lineMarkupAt(state: EditorState, pos: number) {
  const line = state.doc.lineAt(pos);
  return inCodeBlock(state, line.from, line.to) ? null : prefixOf(line.text);
}

/** The level of the heading the main selection's first line is, 0 when it is none. */
export function headingAt(state: EditorState): HeadingLevel {
  return lineMarkupAt(state, state.selection.main.from)?.level ?? 0;
}

/** What a table's menu shows where the selection is in a table's cell (`tableCommandsAt`). */
export type TableState = NonNullable<ReturnType<typeof tableCommandsAt>>;

/**
 * What a toolbar shows: the formats pressed (`formatsAt`), the heading's level (`headingAt`),
 * whether indenting and unindenting would change the selections' lines (`lineShiftsAt`), and
 * the table the selection is in (`tableCommandsAt`), null outside one.
 */
export type FormatState = {
  pressed: ReadonlySet<Format>;
  heading: HeadingLevel;
  canIndent: boolean;
  canOutdent: boolean;
  table: TableState | null;
};

/** A toolbar's state before any selection is known: nothing pressed or to indent, no table. */
export const NO_FORMATS: FormatState = {
  pressed: new Set(),
  heading: 0,
  canIndent: false,
  canOutdent: false,
  table: null,
};

/** The main selection's `FormatState`. */
export const formatStateAt = (state: EditorState): FormatState => ({
  pressed: formatsAt(state),
  heading: headingAt(state),
  ...lineShiftsAt(state),
  table: tableCommandsAt(state),
});

/** Whether `update` may have changed the main selection's `FormatState`. */
export const formatStateChanged = ({ docChanged, selectionSet, startState, state }: ViewUpdate) =>
  docChanged || selectionSet || pendingAt(startState) !== pendingAt(state);

/**
 * The formats the main selection is in, as a toolbar shows them pressed: an inline format it is
 * in (`inlineFormatOn`), a link or a code block that holds it, and its first line's quote and
 * list, outside code blocks, where a line's markup is code.
 */
export function formatsAt(state: EditorState): ReadonlySet<Format> {
  const main = state.selection.main;
  const active = new Set<Format>();
  for (const format of ["bold", "italic", "strike", "code"] as const) {
    if (inlineFormatOn(state, format)) active.add(format);
  }
  if (spanAt(state, main, "Link")) active.add("link");
  if (enclosing(state, main.from, main.to, "FencedCode")) active.add("codeBlock");
  const markup = lineMarkupAt(state, main.from);
  if (markup?.quote) active.add("quote");
  if (markup?.kind) active.add(markup.kind);
  return active;
}
