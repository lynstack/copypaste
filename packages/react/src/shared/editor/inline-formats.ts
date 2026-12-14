import { syntaxTree } from "@codemirror/language";
import {
  type ChangeSet,
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";
import { formatCommand, inCodeBlock, runAround, WORD } from "./format-ranges";
import { lineSpan, prefixOf } from "./line-formats";

export type InlineFormat = "bold" | "italic" | "strike" | "code";

/** Each inline format's syntax node, and the markup typed on both sides of its text. */
const INLINE: Record<InlineFormat, { node: string; mark: string }> = {
  bold: { node: "StrongEmphasis", mark: "**" },
  italic: { node: "Emphasis", mark: "*" },
  strike: { node: "Strikethrough", mark: "~~" },
  code: { node: "InlineCode", mark: "`" },
};

/** A span of an inline format: where it starts and ends with its marks, its text, its marks. */
type Span = {
  from: number;
  to: number;
  textFrom: number;
  textTo: number;
  open: string;
  close: string;
};

type Interval = readonly [number, number];

/** The spans of `format` that overlap or touch `[from, to]`. */
function spansNear(state: EditorState, format: InlineFormat, from: number, to: number): Span[] {
  const spans: Span[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== INLINE[format].node) return;
      // A node of this kind starts and ends with its marks.
      const marks = node.node.cursor();
      marks.firstChild();
      const open = { from: marks.from, to: marks.to };
      marks.parent();
      marks.lastChild();
      spans.push({
        from: node.from,
        to: node.to,
        textFrom: open.to,
        textTo: marks.from,
        open: state.sliceDoc(open.from, open.to),
        close: state.sliceDoc(marks.from, marks.to),
      });
    },
  });
  return spans;
}

/**
 * `[from, to]` within `span`'s text: empty, at its start or end, where it lies before or after
 * the text (a span that only touches it).
 */
const withinText = (span: Span, [from, to]: Interval): Interval => [
  Math.min(Math.max(from, span.textFrom), span.textTo),
  Math.max(Math.min(to, span.textTo), span.textFrom),
];

/** Whether a caret at `pos` sits between an empty pair of `format`'s marks, as `**|**`. */
function emptyPairAt(state: EditorState, pos: number, format: InlineFormat) {
  const { mark } = INLINE[format];
  const at = (from: number, to: number) => state.sliceDoc(from, to);
  // A longer run of the mark's character is another format's, or more marks than a pair.
  return (
    at(pos - mark.length, pos) === mark &&
    at(pos, pos + mark.length) === mark &&
    at(pos - mark.length - 1, pos - mark.length) !== mark[0] &&
    at(pos + mark.length, pos + mark.length + 1) !== mark[0]
  );
}

/** `[from, to]` without the spaces at its ends; empty when it holds only spaces. */
function withoutSpaces(state: EditorState, [from, to]: Interval): Interval {
  const text = state.sliceDoc(from, to);
  return [from + text.length - text.trimStart().length, to - (text.length - text.trimEnd().length)];
}

/**
 * The parts of a selection an inline format applies to: on each line it covers, the text after
 * the line's markup without the spaces at its ends; none blank, none in a code block.
 */
function segmentsOf(state: EditorState, range: SelectionRange): Interval[] {
  const [first, last] = lineSpan(state, range);
  const segments: Interval[] = [];
  for (let n = first.number; n <= last.number; n++) {
    const line = state.doc.line(n);
    const { quote, indent, list, heading } = prefixOf(line.text);
    const textFrom = line.from + quote.length + indent.length + list.length + heading.length;
    const [from, to] = withoutSpaces(state, [
      Math.max(range.from, textFrom),
      Math.min(range.to, line.to),
    ]);
    if (from < to && !inCodeBlock(state, from, to)) segments.push([from, to]);
  }
  return segments;
}

/** Whether every character of `segments` but spaces is in a span of `format`, marks included. */
function allIn(state: EditorState, format: InlineFormat, segments: readonly Interval[]) {
  return (
    segments.length > 0 &&
    segments.every(([from, to]) => {
      const spans = spansNear(state, format, from, to);
      for (let pos = from; pos < to; pos++) {
        const space = /\s/.test(state.sliceDoc(pos, pos + 1));
        if (!space && !spans.some((span) => span.from <= pos && pos < span.to)) return false;
      }
      return true;
    })
  );
}

/** The span of `format` a caret at `pos` touches or is in; null when none is. */
const spanAround = (state: EditorState, pos: number, format: InlineFormat) =>
  spansNear(state, format, pos, pos)[0] ?? null;

/** Whether `pos` is in inline code, inside its marks, where no other format holds. */
export function inCodeSpan(state: EditorState, pos: number): boolean {
  return spansNear(state, "code", pos, pos).some((span) => span.from < pos && pos < span.to);
}

/**
 * Whether what is typed at the main selection, or all of its text, is in `format`, as a toolbar
 * shows it pressed: a caret inside a span's marks or an empty pair; a selection whose every
 * character but spaces is in a span.
 */
export function inlineFormatOn(state: EditorState, format: InlineFormat): boolean {
  const main = state.selection.main;
  if (!main.empty) return allIn(state, format, segmentsOf(state, main));
  const span = spanAround(state, main.head, format);
  const inside = span !== null && span.from < main.head && main.head < span.to;
  return inside || emptyPairAt(state, main.head, format);
}

/**
 * The changes that take `span`'s format off `offs`, parts of its text, keeping it on the rest:
 * the span's marks go, and each part left gets marks of its own (the span's), without the
 * spaces at its ends.
 */
function takeOff(state: EditorState, span: Span, offs: readonly Interval[]): ChangeSpec[] {
  const kept: Interval[] = [];
  let start = span.textFrom;
  for (const [from, to] of [...offs].sort((a, b) => a[0] - b[0])) {
    kept.push([start, from]);
    start = Math.max(start, to);
  }
  kept.push([start, span.textTo]);
  return [
    { from: span.from, to: span.textFrom },
    { from: span.textTo, to: span.to },
    ...kept
      .map((part) => withoutSpaces(state, part))
      .filter(([from, to]) => from < to)
      .flatMap(([from, to]) => [
        { from, insert: span.open },
        { from: to, insert: span.close },
      ]),
  ];
}

/**
 * The changes that put `format` on all of `[from, to]`: one pair of marks around it and every
 * span of the format it overlaps or touches, whose own marks go.
 */
function putOn(state: EditorState, format: InlineFormat, [from, to]: Interval): ChangeSpec[] {
  const spans = spansNear(state, format, from, to);
  const start = Math.min(from, ...spans.map((s) => s.from));
  const end = Math.max(to, ...spans.map((s) => s.to));
  const { mark } = INLINE[format];
  return [
    ...spans.flatMap((s) => [
      { from: s.from, to: s.textFrom },
      { from: s.textTo, to: s.to },
    ]),
    { from: start, insert: mark },
    { from: end, insert: mark },
  ];
}

/** `intervals` sorted, those that overlap or touch merged into one. */
function merged(intervals: readonly Interval[]): Interval[] {
  const out: [number, number][] = [];
  for (const [from, to] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** Where a range ends up once a format's changes apply. */
type Target = (changes: ChangeSet) => SelectionRange;

/**
 * Bold, italic, strikethrough or inline code, as a word processor applies them, outside code
 * blocks. At a caret: inside a span's marks, it steps out past them; just outside them, back
 * in; on a word inside a span, takes the format off that word alone; on another word, wraps it;
 * away from words, opens an empty pair, which a second press removes. Selections, on each line
 * they cover (`segmentsOf`): take the format off where all of them is in it (`allIn`), splitting
 * the spans they are part of; else put it on all of them, merging the spans they overlap or
 * touch.
 */
export const toggleInline = (format: InlineFormat) =>
  formatCommand((state) => {
    const { mark } = INLINE[format];
    const offs = new Map<number, { span: Span; parts: Interval[] }>();
    const takeOffAt = (span: Span, part: Interval) => {
      const entry = offs.get(span.from) ?? { span, parts: [] };
      entry.parts.push(part);
      offs.set(span.from, entry);
    };
    const wraps: Interval[] = [];
    const pairs = new Set<number>();
    const emptyPairs = new Set<number>();
    const segments: Interval[] = [];
    const caretAt =
      (pos: number, assoc: -1 | 1): Target =>
      (changes) =>
        EditorSelection.cursor(changes.mapPos(pos, assoc));

    const targets = state.selection.ranges.map((range): Target => {
      if (!range.empty) {
        const own = segmentsOf(state, range);
        segments.push(...own);
        const first = own[0];
        const last = own.at(-1);
        if (!first || !last) return (changes) => range.map(changes);
        return (changes) => {
          const from = changes.mapPos(first[0], 1);
          const to = changes.mapPos(last[1], -1);
          return range.head < range.anchor
            ? EditorSelection.range(to, from)
            : EditorSelection.range(from, to);
        };
      }
      const pos = range.head;
      if (inCodeBlock(state, pos, pos)) return caretAt(pos, 1);
      if (emptyPairAt(state, pos, format)) {
        emptyPairs.add(pos);
        return caretAt(pos, 1);
      }
      const span = spanAround(state, pos, format);
      if (span) {
        if (pos === span.textTo) return caretAt(span.to, 1);
        if (pos === span.textFrom) return caretAt(span.from, -1);
        if (pos === span.to) return caretAt(span.textTo, -1);
        if (pos === span.from) return caretAt(span.textFrom, 1);
        takeOffAt(span, withinText(span, runAround(state, pos, WORD)));
        return caretAt(pos, 1);
      }
      const word = runAround(state, pos, WORD);
      if (word[0] < word[1]) {
        wraps.push(word);
        return caretAt(pos, pos === word[0] ? 1 : -1);
      }
      pairs.add(pos);
      return (changes) => EditorSelection.cursor(changes.mapPos(pos, -1) + mark.length);
    });

    if (allIn(state, format, segments)) {
      for (const segment of segments) {
        for (const span of spansNear(state, format, ...segment)) {
          takeOffAt(span, withinText(span, segment));
        }
      }
    } else wraps.push(...segments);
    // A span taken off at one caret and put on at another is left to the first.
    const clear = ([from, to]: Interval) =>
      [...offs.values()].every(({ span }) => span.to <= from || span.from >= to);

    const changes = state.changes([
      ...[...offs.values()].flatMap(({ span, parts }) => takeOff(state, span, parts)),
      ...merged(wraps)
        .filter(clear)
        .flatMap((wrap) => putOn(state, format, wrap)),
      ...[...pairs].map((pos) => ({ from: pos, insert: mark + mark })),
      ...[...emptyPairs].map((pos) => ({ from: pos - mark.length, to: pos + mark.length })),
    ]);
    const ranges = targets.map((target) => target(changes));
    return { changes, selection: EditorSelection.create(ranges, state.selection.mainIndex) };
  });
