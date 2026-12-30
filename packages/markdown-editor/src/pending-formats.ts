import {
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
  type ChangeSpec,
  type Extension,
} from "@codemirror/state";
import { EditorView, type Command } from "@codemirror/view";
import { onAndroid } from "./android.ts";
import { INLINE, spanAround, type InlineFormat } from "./inline-spans.ts";

const NONE: ReadonlySet<InlineFormat> = new Set();

/** Sets the formats that wait for the next text typed at the carets. */
export const setPending = StateEffect.define<ReadonlySet<InlineFormat>>();

/** Whether `tr` only types spaces, which take no format: `** a**` is no bold text. */
function typesSpaces(tr: Transaction) {
  let spaces = tr.isUserEvent("input.type");
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    spaces &&= from === to && /^[^\S\n]+$/.test(inserted.toString());
  }, true);
  return spaces;
}

/**
 * The formats turned on at carets on no word, waiting for the text typed there next: until
 * anything but a space is typed, or this device edits or moves the caret otherwise.
 */
const pendingFormats = StateField.define<ReadonlySet<InlineFormat>>({
  create: () => NONE,
  update(pending, tr) {
    for (const effect of tr.effects) if (effect.is(setPending)) return effect.value;
    const edits = tr.docChanged && tr.annotation(Transaction.userEvent) !== undefined;
    if (!edits && !tr.selection) return pending;
    return tr.docChanged && typesSpaces(tr) ? pending : NONE;
  },
});

/** The formats waiting for what is typed next (`pendingFormats`). */
export const pendingAt = (state: EditorState): ReadonlySet<InlineFormat> =>
  state.field(pendingFormats, false) ?? NONE;

/**
 * Whether a format can wait for the next text typed: with `pendingText` in the editor, and not on
 * Android, whose keyboard composes all text, which a change beside it breaks.
 */
export const canPend = (state: EditorState) =>
  state.field(pendingFormats, false) !== undefined && !onAndroid();

/** Where a format's closing marks start, and those marks. */
type FormatEnd = { pos: number; marks: string };

/** Marks the end of a format opened for the text being typed, for Enter to go past. */
export const formatOpened = StateEffect.define<FormatEnd>({
  // An empty change can be shorter than the text a filter's effect points into.
  map: (end, changes) => (changes.empty ? end : { ...end, pos: changes.mapPos(end.pos, 1) }),
});

/** The ends of the formats opened for text typed since, until the caret leaves their line. */
const formatEnds = StateField.define<readonly FormatEnd[]>({
  create: () => [],
  update(ends, tr) {
    const opened = tr.effects.flatMap((effect) => (effect.is(formatOpened) ? [effect.value] : []));
    if (ends.length + opened.length === 0) return ends;
    if (!tr.docChanged && !tr.selection) return ends;
    const { doc, selection } = tr.state;
    const lines = selection.ranges.map(({ head }) => doc.lineAt(head));
    // What is typed at the end of the text goes before its marks.
    const moved = ends.map((end) => ({ ...end, pos: tr.changes.mapPos(end.pos, 1) }));
    return [...moved, ...opened].filter(
      ({ pos, marks }) =>
        lines.some(({ from, to }) => from <= pos && pos <= to) &&
        doc.sliceString(pos, pos + marks.length) === marks,
    );
  },
});

/** Each format in the order its marks go in, the outermost first: code's hold no others. */
const OUTERMOST_FIRST: readonly InlineFormat[] = ["bold", "italic", "strike", "code"];

/** The marks that open and close, at `pos`, the formats that wait and that it isn't in yet. */
function marksAt(state: EditorState, pos: number): { open: string; close: string } | null {
  const pending = pendingAt(state);
  const marks = OUTERMOST_FIRST.filter(
    (format) => pending.has(format) && !spanAround(state, pos, format),
  ).map((format) => INLINE[format].mark);
  return marks.length > 0 ? { open: marks.join(""), close: marks.toReversed().join("") } : null;
}

/**
 * Puts the formats that wait on the text typed, or pasted in one line, at the carets: their marks
 * around it, past the spaces it starts with, and the caret before the closing ones.
 */
export const formatTyped = EditorState.transactionFilter.of((tr) => {
  const { startState } = tr;
  const typed = tr.isUserEvent("input.type") || tr.isUserEvent("input.paste");
  if (pendingAt(startState).size === 0 || !tr.docChanged || !typed) return tr;
  // `compositionstart` has opened the format an IME's text goes in.
  if (tr.isUserEvent("input.type.compose")) return tr;
  const changes: ChangeSpec[] = [];
  const ends: FormatEnd[] = [];
  tr.changes.iterChanges((from, to, fromB, toB, inserted) => {
    const text = inserted.toString();
    const marks = marksAt(startState, from);
    if (from !== to || !text.trim() || text.includes("\n") || !marks) return;
    const start = fromB + text.length - text.trimStart().length;
    changes.push({ from: start, insert: marks.open }, { from: toB, insert: marks.close });
    ends.push({ pos: toB, marks: marks.close });
  }, true);
  if (changes.length === 0) return tr;
  const set = tr.state.changes(changes);
  return [
    tr,
    {
      changes: set,
      selection: tr.newSelection.map(set, -1),
      effects: ends.map((end) => formatOpened.of({ ...end, pos: set.mapPos(end.pos, -1) })),
      sequential: true,
    },
  ];
});

/**
 * Opens the formats that wait before an IME composes text, with the caret between their marks: a
 * change beside text being composed would break the composition.
 */
const formatComposed = EditorView.domEventObservers({
  compositionstart(_event, view) {
    const { state } = view;
    if (pendingAt(state).size === 0 || state.readOnly) return;
    const ends: FormatEnd[] = [];
    const changes = state.changes(
      state.selection.ranges.flatMap(({ head }): ChangeSpec[] => {
        const marks = marksAt(state, head);
        if (!marks) return [];
        ends.push({ pos: head, marks: marks.close });
        return [{ from: head, insert: marks.open + marks.close }];
      }),
    );
    const caret = (pos: number) => {
      const end = ends.find((each) => each.pos === pos);
      return changes.mapPos(pos, 1) - (end?.marks.length ?? 0);
    };
    view.dispatch({
      changes,
      selection: EditorSelection.create(
        state.selection.ranges.map(({ head }) => EditorSelection.cursor(caret(head))),
        state.selection.mainIndex,
      ),
      effects: ends.map((end) => formatOpened.of({ ...end, pos: caret(end.pos) })),
      userEvent: "input",
    });
  },
});

/**
 * Enter at the end of text typed in a format opened for it (`formatEnds`): past its closing
 * marks, to go on plain. False elsewhere.
 */
export const leaveFormat: Command = ({ state, dispatch }) => {
  const ends = state.field(formatEnds, false) ?? [];
  const past = (pos: number): number => {
    const end = ends.find((each) => each.pos === pos);
    return end ? past(pos + end.marks.length) : pos;
  };
  const { ranges, mainIndex } = state.selection;
  if (state.readOnly || !ranges.every(({ empty, head }) => empty && past(head) > head))
    return false;
  dispatch(
    state.update({
      selection: EditorSelection.create(
        ranges.map(({ head }) => EditorSelection.cursor(past(head))),
        mainIndex,
      ),
      scrollIntoView: true,
      userEvent: "select",
    }),
  );
  return true;
};

/** What lets a format wait for the text typed next; `formatTyped` then puts it on that text. */
export const pendingText: Extension = [pendingFormats, formatEnds, formatComposed];
