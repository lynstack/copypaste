import { syntaxTree } from "@codemirror/language";
import {
  type ChangeSet,
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";
import { formatCommand } from "./format-ranges.ts";
import { lineSpan, prefixOf } from "./line-formats.ts";

export type InlineFormat = "bold" | "italic" | "strike" | "code";

/** Each inline format's syntax node, and the markup typed on both sides of its text. */
const INLINE: Record<InlineFormat, { node: string; mark: string }> = {
  bold: { node: "StrongEmphasis", mark: "**" },
  italic: { node: "Emphasis", mark: "*" },
  strike: { node: "Strikethrough", mark: "~~" },
  code: { node: "InlineCode", mark: "`" },
};

/** A span of an inline format: where it starts and ends with its marks, and where its text does. */
type Span = {
  from: number;
  to: number;
  textFrom: number;
  textTo: number;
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
      const textFrom = marks.to;
      marks.parent();
      marks.lastChild();
      spans.push({
        from: node.from,
        to: node.to,
        textFrom,
        textTo: marks.from,
      });
    },
  });
  return spans;
}

/** `[from, to]` without the spaces at its ends; empty when it holds only spaces. */
function withoutSpaces(state: EditorState, [from, to]: Interval): Interval {
  const text = state.sliceDoc(from, to);
  return [from + text.length - text.trimStart().length, to - (text.length - text.trimEnd().length)];
}

/**
 * The parts of a selection an inline format applies to: on each line it covers, the text after
 * the line's markup without the spaces at its ends; none blank.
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
    if (from < to) segments.push([from, to]);
  }
  return segments;
}

/**
 * The empty pair of `format`'s marks a caret at `pos` sits in, as `**|**`, which Markdown reads
 * as no span; null when it sits in none.
 */
function emptyPairAt(state: EditorState, pos: number, format: InlineFormat): Span | null {
  const { mark } = INLINE[format];
  const from = pos - mark.length;
  const to = pos + mark.length;
  // A longer run of the mark's character is another format's, or more marks than a pair.
  const pair =
    state.sliceDoc(from, pos) === mark &&
    state.sliceDoc(pos, to) === mark &&
    state.sliceDoc(from - 1, from) !== mark[0] &&
    state.sliceDoc(to, to + 1) !== mark[0];
  return pair ? { from, to, textFrom: pos, textTo: pos } : null;
}

/**
 * The span of `format` a caret at `pos` is in or touches, at either edge, or the empty pair it
 * sits in (`emptyPairAt`); null when neither is.
 */
const spanAround = (state: EditorState, pos: number, format: InlineFormat) =>
  spansNear(state, format, pos, pos)[0] ?? emptyPairAt(state, pos, format);

/** The span of `format` that holds all of `[from, to]`, its marks included; null when none does. */
const spanHolding = (state: EditorState, format: InlineFormat, [from, to]: Interval) =>
  spansNear(state, format, from, to).find((span) => span.from <= from && to <= span.to) ?? null;

/**
 * The spans of `format` a range is in: the one its caret touches, or the one each of a
 * selection's `segments` is in. Null when the caret touches none, or a segment is in none, and
 * for a selection with no segments.
 */
function spansHolding(
  state: EditorState,
  format: InlineFormat,
  range: SelectionRange,
  segments: readonly Interval[],
): Span[] | null {
  if (range.empty) {
    const span = spanAround(state, range.head, format);
    return span && [span];
  }
  const spans = segments.map((segment) => spanHolding(state, format, segment));
  return spans.length > 0 && spans.every((span) => span !== null) ? spans : null;
}

/**
 * Whether the main selection is in `format`, as a toolbar shows it pressed: a caret a span holds
 * or touches; a selection whose text, on each line, one span holds.
 */
export function inlineFormatOn(state: EditorState, format: InlineFormat): boolean {
  const main = state.selection.main;
  return spansHolding(state, format, main, segmentsOf(state, main)) !== null;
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

/** `[from, to]` grown to hold every span of `format` it overlaps or touches. */
function withSpans(state: EditorState, format: InlineFormat, [from, to]: Interval): Interval {
  const spans = spansNear(state, format, from, to);
  return [Math.min(from, ...spans.map((s) => s.from)), Math.max(to, ...spans.map((s) => s.to))];
}

/** The changes that remove `span`'s marks, keeping its text. */
const unwrap = (span: Span): ChangeSpec[] => [
  { from: span.from, to: span.textFrom },
  { from: span.textTo, to: span.to },
];

/**
 * The changes that put `format` on all of `[from, to]`, which holds whole spans (`withSpans`):
 * one pair of marks around it, the marks of the spans in it gone.
 */
function putOn(state: EditorState, format: InlineFormat, [from, to]: Interval): ChangeSpec[] {
  const { mark } = INLINE[format];
  return [
    ...spansNear(state, format, from, to).flatMap(unwrap),
    { from, insert: mark },
    { from: to, insert: mark },
  ];
}

/** Where a range ends up once a format's changes apply. */
type Target = (changes: ChangeSet) => SelectionRange;

/**
 * Bold, italic, strikethrough or inline code, as Obsidian's commands toggle them. Where every
 * range is in the format (`spansHolding`), removes the marks of the spans they are in, whole;
 * a caret at the end of a span's text steps out past its closing marks instead, and an empty
 * pair of marks goes. Else each range not in it gets it: a caret's word (`wordAt`), with the
 * caret kept in it, or after the marks from the word's end; an empty pair with the caret inside
 * where the caret is on no word; a selection's text on each line (`segmentsOf`), in one pair with
 * the spans it overlaps or touches, the selection kept on the text.
 */
export const toggleInline = (format: InlineFormat) =>
  formatCommand((state) => {
    const { mark } = INLINE[format];
    const ranges = state.selection.ranges.map((range) => {
      const segments = range.empty ? [] : segmentsOf(state, range);
      return { range, segments, spans: spansHolding(state, format, range, segments) };
    });
    /**
     * A selection kept on its text: from its first segment to its last, inside the marks that
     * went in around `wraps`.
     */
    const selected =
      ({ range, segments }: (typeof ranges)[number], wraps: readonly Interval[]): Target =>
      (changes) => {
        const first = segments[0];
        const last = segments.at(-1);
        if (!first || !last) return range.map(changes);
        // The marks went in at the start of the one of `wraps` that holds the first segment, the
        // last that starts before it.
        const from = Math.max(
          changes.mapPos(first[0], 1),
          ...wraps
            .filter((wrap) => wrap[0] <= first[0])
            .map((wrap) => changes.mapPos(wrap[0], -1) + mark.length),
        );
        const to = changes.mapPos(last[1], -1);
        return range.head < range.anchor
          ? EditorSelection.range(to, from)
          : EditorSelection.range(from, to);
      };
    const done = (specs: ChangeSpec[], targets: Target[]) => {
      const changes = state.changes(specs);
      return {
        changes,
        selection: EditorSelection.create(
          targets.map((target) => target(changes)),
          state.selection.mainIndex,
        ),
      };
    };

    const held = ranges.flatMap(({ range, spans }) => (spans === null ? [] : [{ range, spans }]));
    if (held.length === ranges.length) {
      const gone = new Map<number, Span>();
      const targets = held.map(({ range, spans }): Target => {
        const [span] = spans;
        // After `**hello`, the command ends the span as typing its closing marks would.
        const stepsOut =
          range.empty && span && range.head === span.textTo && span.textFrom < span.textTo;
        if (stepsOut) return (changes) => EditorSelection.cursor(changes.mapPos(span.to, 1));
        for (const each of spans) gone.set(each.from, each);
        return (changes) => range.map(changes);
      });
      return done([...gone.values()].flatMap(unwrap), targets);
    }

    const words: Interval[] = [];
    const pairs = new Set<number>();
    for (const { range, spans } of ranges) {
      if (spans !== null || !range.empty) continue;
      const word = state.wordAt(range.head);
      if (word) words.push([word.from, word.to]);
      else pairs.add(range.head);
    }
    const wraps = merged(
      [...words, ...ranges.flatMap(({ spans, segments }) => (spans === null ? segments : []))].map(
        (wrap) => withSpans(state, format, wrap),
      ),
    );
    const targets = ranges.map((entry): Target => {
      const { range, spans } = entry;
      if (spans !== null) return (changes) => range.map(changes);
      if (!range.empty) return selected(entry, wraps);
      const pos = range.head;
      return pairs.has(pos)
        ? (changes) => EditorSelection.cursor(changes.mapPos(pos, -1) + mark.length)
        : (changes) => EditorSelection.cursor(changes.mapPos(pos, 1));
    });
    return done(
      [
        ...wraps.flatMap((wrap) => putOn(state, format, wrap)),
        ...[...pairs].map((pos) => ({ from: pos, insert: mark + mark })),
      ],
      targets,
    );
  });
