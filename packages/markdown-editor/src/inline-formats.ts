import {
  type ChangeSet,
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";
import { formatCommand } from "./format-ranges.ts";
import {
  INLINE,
  spanAround,
  spansNear,
  type InlineFormat,
  type Interval,
  type Span,
} from "./inline-spans.ts";
import { lineSpan, prefixOf } from "./line-formats.ts";
import { canPend, formatOpened, pendingAt, setPending } from "./pending-formats.ts";
import { wordAt } from "./words.ts";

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
 * or touches, or whose next text gets the format (`pendingAt`); a selection whose text, on each
 * line, one span holds.
 */
export function inlineFormatOn(state: EditorState, format: InlineFormat): boolean {
  const main = state.selection.main;
  if (main.empty && pendingAt(state).has(format)) return true;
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
 * range is in the format (`spansHolding`), removes the marks of the spans they are in, whole, an
 * empty pair too; with `stepsOut`, as a shortcut does, a caret at the end of a span's text goes
 * past its closing marks instead. Else each range not in it gets it: a caret's word (`wordAt`),
 * with the caret kept in it, or after the marks from the word's end; a selection's text on each
 * line (`segmentsOf`), in one pair with the spans it overlaps or touches, the selection kept on
 * the text. For a caret on no word, the text stays as it is and the format waits for what is
 * typed there next (`pendingAt`), until the command runs again; where none can wait
 * (`canPend`), an empty pair goes in, the caret inside.
 */
export const toggleInline = (format: InlineFormat, { stepsOut = false } = {}) =>
  formatCommand((state) => {
    const { mark } = INLINE[format];
    const pending = pendingAt(state);
    const ranges = state.selection.ranges.map((range) => {
      const segments = range.empty ? [] : segmentsOf(state, range);
      const spans = spansHolding(state, format, range, segments);
      const word = range.empty && spans === null ? wordAt(state, range.head) : null;
      return { range, segments, spans, word, bare: range.empty && spans === null && !word };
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
    const bareAt = new Set(ranges.flatMap(({ range, bare }) => (bare ? [range.head] : [])));
    const waits = canPend(state) && bareAt.size > 0;
    /** Where an empty pair of marks goes in, for formats that can't wait. */
    const pairs = waits ? [] : [...bareAt];
    /** The edit, and with it, the formats that wait at the carets on no word: `next`. */
    const done = (specs: ChangeSpec[], targets: Target[], next: Iterable<InlineFormat>) => {
      const changes = state.changes(specs);
      return {
        changes,
        effects: [
          ...(waits ? [setPending.of(new Set(next))] : []),
          ...pairs.map((pos) =>
            formatOpened.of({ pos: changes.mapPos(pos, -1) + mark.length, marks: mark }),
          ),
        ],
        selection: EditorSelection.create(
          targets.map((target) => target(changes)),
          state.selection.mainIndex,
        ),
      };
    };

    if (ranges.every(({ spans, bare }) => spans !== null || (bare && pending.has(format)))) {
      const gone = new Map<number, Span>();
      const targets = ranges.map(({ range, spans }): Target => {
        const [span] = spans ?? [];
        // After `**hello`, the shortcut ends the span as typing its closing marks would.
        const atEnd =
          range.empty && span && range.head === span.textTo && span.textFrom < span.textTo;
        if (stepsOut && atEnd) {
          return (changes) => EditorSelection.cursor(changes.mapPos(span.to, 1));
        }
        for (const each of spans ?? []) gone.set(each.from, each);
        return (changes) => range.map(changes);
      });
      return done(
        [...gone.values()].flatMap(unwrap),
        targets,
        [...pending].filter((other) => other !== format),
      );
    }

    const wraps = merged(
      ranges
        .flatMap(({ spans, segments, word }): readonly Interval[] =>
          spans === null ? (word ? [[word.from, word.to]] : segments) : [],
        )
        .map((wrap) => withSpans(state, format, wrap)),
    );
    const targets = ranges.map((entry): Target => {
      const { range, spans, bare } = entry;
      if (spans !== null || (bare && waits)) return (changes) => range.map(changes);
      if (!range.empty) return selected(entry, wraps);
      const pos = range.head;
      return bare
        ? (changes) => EditorSelection.cursor(changes.mapPos(pos, -1) + mark.length)
        : (changes) => EditorSelection.cursor(changes.mapPos(pos, 1));
    });
    return done(
      [
        ...wraps.flatMap((wrap) => putOn(state, format, wrap)),
        ...pairs.map((pos) => ({ from: pos, insert: mark + mark })),
      ],
      targets,
      [...pending, format],
    );
  });
