import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { Command } from "@codemirror/view";
import {
  enclosing,
  formatCommand,
  inCodeBlock,
  NOT_SPACE,
  runAround,
  spanAt,
  trimmed,
} from "./format-ranges";
import { inCodeSpan, inlineFormatOn, toggleInline } from "./inline-formats";
import {
  lineSpan,
  linesOf,
  prefixOf,
  toggleHeading,
  toggleList,
  toggleQuote,
} from "./line-formats";

/** The formats a toolbar or a shortcut applies, each by writing its Markdown into the text. */
export const FORMATS = [
  "bold",
  "italic",
  "strike",
  "code",
  "heading",
  "quote",
  "bulletList",
  "orderedList",
  "taskList",
  "link",
  "codeBlock",
] as const;
export type Format = (typeof FORMATS)[number];

const URL_ONLY = /^(?:https?:\/\/|mailto:)\S+$/;
/** What a new link's address starts as, selected to be typed over. */
const NEW_TARGET = "https://";

/**
 * A link, outside code blocks: removes it where the selection is inside one (`spanAt`), keeping
 * its text and dropping its address; else makes the selection its text and selects the address
 * to type, makes a selected address, or the address at a caret, its target with the caret on its
 * text, or opens an empty link with the caret on its text.
 */
const toggleLink = formatCommand((state) =>
  state.changeByRange((range) => {
    if (inCodeBlock(state, range.from, range.to)) return { range };
    const link = spanAt(state, range, "Link");
    // `[`, `]`, then the address's `(` and `)`.
    const [open, textEnd] = link?.getChildren("LinkMark") ?? [];
    if (link && open && textEnd) {
      const set = state.changes([
        { from: open.from, to: open.to },
        { from: textEnd.from, to: link.to },
      ]);
      return { changes: set, range: EditorSelection.cursor(set.mapPos(range.head)) };
    }
    const [address, addressEnd] = range.empty
      ? runAround(state, range.head, NOT_SPACE)
      : trimmed(state, range);
    if (URL_ONLY.test(state.sliceDoc(address, addressEnd))) {
      return {
        changes: [
          { from: address, insert: "[](" },
          { from: addressEnd, insert: ")" },
        ],
        range: EditorSelection.cursor(address + 1),
      };
    }
    const [from, to] = range.empty ? [range.head, range.head] : [address, addressEnd];
    const targetAt = to + 3;
    return {
      changes: [
        { from, insert: "[" },
        { from: to, insert: `](${NEW_TARGET})` },
      ],
      range: range.empty
        ? EditorSelection.cursor(from + 1)
        : EditorSelection.range(targetAt, targetAt + NEW_TARGET.length),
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
 * A code block at the main selection: removes the fences of the block it is in (`unfence`);
 * else opens an empty block with the caret inside on blank lines, or fences the lines it covers,
 * inside the quote its first line is in.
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
  const { quote } = prefixOf(first.text);
  return {
    changes: [
      { from: first.from, insert: `${quote}\`\`\`\n` },
      { from: last.to, insert: `\n${quote}\`\`\`` },
    ],
  };
});

/**
 * The formats the main selection can't take, as a toolbar shows them disabled: in a code block,
 * all but the code block's own button, which removes a fenced one; on lines some of which are
 * code, a link and a code block, which would take the code in; in inline code, the inline
 * formats and a link, whose markup would be code there.
 */
export function unavailableAt(state: EditorState): ReadonlySet<Format> {
  const main = state.selection.main;
  const lines = linesOf(state, main);
  if (lines.every(({ code }) => code)) {
    const inFence = enclosing(state, main.from, main.to, "FencedCode") !== null;
    return new Set(FORMATS.filter((format) => !inFence || format !== "codeBlock"));
  }
  const unavailable = new Set<Format>();
  if (lines.some(({ code }) => code)) unavailable.add("link").add("codeBlock");
  if (inCodeSpan(state, main.from) || inCodeSpan(state, main.to)) {
    for (const format of ["bold", "italic", "strike", "link"] as const) unavailable.add(format);
  }
  return unavailable;
}

/** `command`, refused where `format` is unavailable (`unavailableAt`). */
const where =
  (format: Format, command: Command): Command =>
  (view) =>
    !unavailableAt(view.state).has(format) && command(view);

/** Each format's command: what a toolbar button or a shortcut runs. */
export const FORMAT_COMMANDS: Record<Format, Command> = {
  bold: where("bold", toggleInline("bold")),
  italic: where("italic", toggleInline("italic")),
  strike: where("strike", toggleInline("strike")),
  code: where("code", toggleInline("code")),
  heading: where("heading", toggleHeading),
  quote: where("quote", toggleQuote),
  bulletList: where("bulletList", toggleList("bulletList")),
  orderedList: where("orderedList", toggleList("orderedList")),
  taskList: where("taskList", toggleList("taskList")),
  link: where("link", toggleLink),
  codeBlock: where("codeBlock", toggleCodeBlock),
};

/** What a toolbar shows of the formats: pressed (`formatsAt`), disabled (`unavailableAt`). */
export type FormatState = { pressed: ReadonlySet<Format>; unavailable: ReadonlySet<Format> };

/** The main selection's `FormatState`. */
export const formatStateAt = (state: EditorState): FormatState => ({
  pressed: formatsAt(state),
  unavailable: unavailableAt(state),
});

/**
 * The formats the main selection is in, as a toolbar shows them pressed: for an inline format,
 * what is typed at a caret or all of a selection's text (`inlineFormatOn`); its line's formats
 * only outside code blocks, where a line's markup is code.
 */
export function formatsAt(state: EditorState): ReadonlySet<Format> {
  const main = state.selection.main;
  const active = new Set<Format>();
  for (const format of ["bold", "italic", "strike", "code"] as const) {
    if (inlineFormatOn(state, format)) active.add(format);
  }
  if (spanAt(state, main, "Link")) active.add("link");
  if (enclosing(state, main.from, main.to, "FencedCode")) active.add("codeBlock");
  const line = state.doc.lineAt(main.from);
  if (inCodeBlock(state, line.from, line.to)) return active;
  const prefix = prefixOf(line.text);
  if (prefix.level > 0) active.add("heading");
  if (prefix.quote) active.add("quote");
  if (prefix.kind) active.add(prefix.kind);
  return active;
}
