import type { ChangeSpec, EditorState, Line, SelectionRange } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

/** A list format: what a line's marker makes it. */
type ListFormat = "bulletList" | "orderedList" | "taskList";

/** A heading's levels, 0 being text that is no heading. */
export const HEADING_LEVELS = [0, 1, 2, 3, 4, 5, 6] as const;
export type HeadingLevel = (typeof HEADING_LEVELS)[number];

/** The line markup before a line's text: quote markers, indent, a list marker with a task box. */
const LINE_PREFIX =
  /^((?:[ \t]*>[ \t]?)*)([ \t]*)(?:(?:([-*+])|(\d{1,9})[.)])[ \t]+(\[[ xX]\][ \t]+)?)?(#{1,6}[ \t]+)?/;

/** The markup that opens a line, each part as typed (empty when the line has none). */
type LinePrefix = {
  quote: string;
  indent: string;
  /** The list marker with its space and task box. */
  list: string;
  /** The task box with its space, the last part of `list`. */
  box: string;
  kind: ListFormat | null;
  /** The heading's `#`s with their space. */
  heading: string;
  /** The heading's level, 0 outside a heading. */
  level: HeadingLevel;
};

export function prefixOf(text: string): LinePrefix {
  // The pattern matches every line, if only with empty groups.
  const [all = "", quote = "", indent = "", bullet, number, box = "", heading = ""] =
    LINE_PREFIX.exec(text) ?? [];
  const list = all.slice(quote.length + indent.length, all.length - heading.length);
  const kind: ListFormat | null = box
    ? "taskList"
    : bullet
      ? "bulletList"
      : number
        ? "orderedList"
        : null;
  // The pattern takes one to six `#`s, or none.
  const level = heading.trim().length as HeadingLevel;
  return { quote, indent, list, box, kind, heading, level };
}

/** A line a selection covers, with its markup. */
type CoveredLine = { line: Line; prefix: LinePrefix; blank: boolean };

/**
 * The first and last lines a selection covers; a selection ending at a line's start leaves that
 * line out.
 */
export function lineSpan(state: EditorState, range: SelectionRange): [Line, Line] {
  const first = state.doc.lineAt(range.from);
  const end = state.doc.lineAt(range.to);
  const endsBefore = !range.empty && end.from === range.to;
  return [first, endsBefore ? state.doc.line(end.number - 1) : end];
}

/** The lines a selection covers (`lineSpan`), each with its markup. */
export function linesOf(state: EditorState, range: SelectionRange): CoveredLine[] {
  const [first, last] = lineSpan(state, range);
  const lines: CoveredLine[] = [];
  for (let n = first.number; n <= last.number; n++) {
    const line = state.doc.line(n);
    lines.push({ line, prefix: prefixOf(line.text), blank: line.text.trim() === "" });
  }
  return lines;
}

/**
 * Applies `change` to the lines each selection covers, a line two selections share once. A caret
 * where markup goes in stays after it, ready to type the line's text.
 */
function changeLines(
  { state, dispatch }: Pick<EditorView, "state" | "dispatch">,
  change: (lines: CoveredLine[]) => ChangeSpec[],
): boolean {
  if (state.readOnly) return false;
  const seen = new Set<number>();
  const changes = state.selection.ranges.flatMap((range) => {
    const lines = linesOf(state, range).filter(({ line }) => !seen.has(line.number));
    for (const { line } of lines) seen.add(line.number);
    return change(lines);
  });
  const set = state.changes(changes);
  dispatch(
    state.update({
      changes: set,
      selection: state.selection.map(set, 1),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

/** The lines a line format changes: a lone line even if blank, else the lines not blank. */
const itemsOf = (lines: CoveredLine[]) =>
  lines.length === 1 ? lines : lines.filter(({ blank }) => !blank);

/** Where a line's list marker starts, after its quote markers and indent. */
const listAt = ({ line, prefix }: CoveredLine) =>
  line.from + prefix.quote.length + prefix.indent.length;

/**
 * Makes each line (`itemsOf`) a heading of `level`, 1 to 6, or with 0 plain text again. A list
 * item's heading goes after its marker (`- # Item`), a quoted line's after its `>`.
 */
export const setHeading =
  (level: HeadingLevel): Command =>
  (view) =>
    changeLines(view, (lines) =>
      itemsOf(lines).map((item) => {
        const at = listAt(item) + item.prefix.list.length;
        const insert = level > 0 ? `${"#".repeat(level)} ` : "";
        return { from: at, to: at + item.prefix.heading.length, insert };
      }),
    );

const QUOTE_MARKER = /^[ \t]*>[ \t]?/;

/**
 * Takes one `>` off lines all quoted (blank ones aside, some not), else quotes each line not
 * quoted yet, blank ones too, so the lines stay one quote.
 */
export const toggleQuote: Command = (view) =>
  changeLines(view, (lines) => {
    const quoted =
      lines.some(({ blank }) => !blank) &&
      lines.every(({ prefix, blank }) => blank || prefix.quote);
    return lines.flatMap(({ line, prefix }): ChangeSpec[] => {
      if (!quoted) return prefix.quote ? [] : [{ from: line.from, insert: "> " }];
      const marker = QUOTE_MARKER.exec(line.text)?.[0] ?? "";
      return [{ from: line.from, to: line.from + marker.length }];
    });
  });

/** The marker a bullet or ordered list gives its `n`th line, counted from 0. */
const markerOf = (kind: "bulletList" | "orderedList", n: number) =>
  kind === "orderedList" ? `${n + 1}. ` : "- ";

/**
 * Removes the markers of lines (`itemsOf`) all items of a bullet or ordered list of `kind`, else
 * makes each line not one an item of it, in place of another kind's marker and of a task's box.
 * Ordered items are numbered from 1 here: `keepListsNumbered` numbers them on from their list's
 * first.
 */
export const toggleList =
  (kind: "bulletList" | "orderedList"): Command =>
  (view) =>
    changeLines(view, (lines) => {
      const items = itemsOf(lines);
      const all = items.every(({ prefix }) => prefix.kind === kind);
      return items.flatMap((item, n) => {
        if (!all && item.prefix.kind === kind) return [];
        const at = listAt(item);
        const insert = all ? "" : markerOf(kind, n);
        return [{ from: at, to: at + item.prefix.list.length, insert }];
      });
    });

/** A task's box, unchecked or checked, with the space after it. */
const BOX = { open: "[ ] ", done: "[x] " };

/**
 * A task's box on each line (`itemsOf`), as Obsidian's "Toggle checkbox status". Lines all
 * tasks: checks every box, or unchecks them all where each is checked.
 * Else each line changes on its own: a task loses its box, a list item gets an unchecked one,
 * and any other line becomes a task (`- [ ] `).
 */
export const toggleTask: Command = (view) =>
  changeLines(view, (lines) => {
    const items = itemsOf(lines);
    const all = items.every(({ prefix }) => prefix.box);
    const done = items.every(({ prefix }) => prefix.box[1] !== " ");
    return items.map((item) => {
      const { list, box } = item.prefix;
      const at = listAt(item) + list.length - box.length;
      if (all) return { from: at, to: at + box.length, insert: done ? BOX.open : BOX.done };
      if (box) return { from: at, to: at + box.length };
      return { from: at, insert: list ? BOX.open : `- ${BOX.open}` };
    });
  });
