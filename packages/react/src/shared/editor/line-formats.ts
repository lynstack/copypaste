import type { ChangeSpec, EditorState, Line, SelectionRange } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { inCodeBlock } from "./format-ranges";

/** A list format: what a line's marker makes it. */
export type ListFormat = "bulletList" | "orderedList" | "taskList";

/** The line markup before a line's text: quote markers, indent, a list marker with a task box. */
const LINE_PREFIX =
  /^((?:[ \t]*>[ \t]?)*)([ \t]*)(?:(?:([-*+])|(\d{1,9})[.)])[ \t]+(\[[ xX]\][ \t]+)?)?(#{1,6}[ \t]+)?/;

/** The markup that opens a line, each part as typed (empty when the line has none). */
type LinePrefix = {
  quote: string;
  indent: string;
  /** The list marker with its space and task box. */
  list: string;
  kind: ListFormat | null;
  /** The heading's `#`s with their space. */
  heading: string;
  /** The heading's level, 0 outside a heading. */
  level: number;
};

export function prefixOf(text: string): LinePrefix {
  // The pattern matches every line, if only with empty groups.
  const [all = "", quote = "", indent = "", bullet, number, task, heading = ""] =
    LINE_PREFIX.exec(text) ?? [];
  const list = all.slice(quote.length + indent.length, all.length - heading.length);
  const kind: ListFormat | null = task
    ? "taskList"
    : bullet
      ? "bulletList"
      : number
        ? "orderedList"
        : null;
  return { quote, indent, list, kind, heading, level: heading.trim().length };
}

/** A line a selection covers, with its markup, and whether it is code (`inCodeBlock`). */
type CoveredLine = { line: Line; prefix: LinePrefix; blank: boolean; code: boolean };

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
    lines.push({
      line,
      prefix: prefixOf(line.text),
      blank: line.text.trim() === "",
      code: inCodeBlock(state, line.from, line.to),
    });
  }
  return lines;
}

/**
 * Applies `change` to the lines each selection covers, a line two selections share once and a
 * line of code never, as markup there would change the code. A caret where markup goes in stays
 * after it, ready to type the line's text.
 */
function changeLines(
  { state, dispatch }: Pick<EditorView, "state" | "dispatch">,
  change: (lines: CoveredLine[]) => ChangeSpec[],
): boolean {
  if (state.readOnly) return false;
  const seen = new Set<number>();
  const changes = state.selection.ranges.flatMap((range) => {
    const lines = linesOf(state, range).filter(({ line, code }) => !code && !seen.has(line.number));
    for (const { line } of lines) seen.add(line.number);
    return change(lines);
  });
  const set = state.changes(changes);
  dispatch(
    state.update({ changes: set, selection: state.selection.map(set, 1), scrollIntoView: true }),
  );
  return true;
}

/** Heading levels the toolbar steps through: 1, 2, 3, then plain text again. */
const nextLevel = (level: number) => (level < 3 ? level + 1 : 0);

/** The lines a line format changes: a lone line even if blank, else the lines not blank. */
const itemsOf = (lines: CoveredLine[]) =>
  lines.length === 1 ? lines : lines.filter(({ blank }) => !blank);

/** A heading on each line (`itemsOf`), all at the level after the first line's. */
export const toggleHeading: Command = (view) =>
  changeLines(view, (lines) => {
    const items = itemsOf(lines);
    const level = nextLevel(items[0]?.prefix.level ?? 0);
    return items.map(({ line, prefix }) => {
      const at = line.from + prefix.quote.length + prefix.indent.length + prefix.list.length;
      const insert = level ? `${"#".repeat(level)} ` : "";
      return { from: at, to: at + prefix.heading.length, insert };
    });
  });

const QUOTE_MARKER = /^[ \t]*>[ \t]?/;

/** Unquotes lines all quoted (blank ones aside, some not), else quotes each line. */
export const toggleQuote: Command = (view) =>
  changeLines(view, (lines) => {
    const quoted =
      lines.some(({ blank }) => !blank) &&
      lines.every(({ prefix, blank }) => blank || prefix.quote);
    return lines.map(({ line }) => {
      if (!quoted) return { from: line.from, insert: "> " };
      const marker = QUOTE_MARKER.exec(line.text)?.[0] ?? "";
      return { from: line.from, to: line.from + marker.length };
    });
  });

/** The marker a list of `kind` gives its `n`th line, counted from 0. */
const markerOf = (kind: ListFormat, n: number) =>
  kind === "orderedList" ? `${n + 1}. ` : kind === "taskList" ? "- [ ] " : "- ";

/**
 * Removes the markers of lines all in a list of `kind`, else makes each line an item of it,
 * replacing another kind's marker. Blank lines among others are left alone.
 */
export const toggleList =
  (kind: ListFormat): Command =>
  (view) =>
    changeLines(view, (lines) => {
      const items = itemsOf(lines);
      const all = items.every(({ prefix }) => prefix.kind === kind);
      return items.map(({ line, prefix }, n) => {
        const at = line.from + prefix.quote.length + prefix.indent.length;
        return { from: at, to: at + prefix.list.length, insert: all ? "" : markerOf(kind, n) };
      });
    });
