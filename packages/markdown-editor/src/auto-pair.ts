import {
  CharCategory,
  EditorSelection,
  MapMode,
  RangeSet,
  RangeValue,
  StateEffect,
  StateField,
  type ChangeSpec,
  type EditorState,
  type Extension,
  type SelectionRange,
  type Transaction,
} from "@codemirror/state";
import { EditorView, type Command } from "@codemirror/view";
import { onAndroid } from "./android.ts";
import { continuationOf } from "./list-items.ts";
import { isUnspaced } from "./words.ts";

/** Each character that gets a closing one, with it: a bracket's, or the character again. */
const CLOSERS: Readonly<Record<string, string>> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "*": "*",
  _: "_",
  "`": "`",
  "~": "~",
  "=": "=",
};

/** Those that only wrap a selection: typed at a caret, each is one character. */
const WRAP_ONLY: ReadonlySet<string> = new Set(["~", "="]);

/** What a bracket is closed in front of, besides a space and a line's end. */
const CLOSED_BEFORE = `)]}:;>"'`;

/** The fence a third backtick opens and closes. */
const FENCE = "```";

/** Two backticks, and no third before them: what a third one makes a fence of. */
const TWO_BACKTICKS = /(?:^|[^`])``$/;

const closerTyped = StateEffect.define<number>({
  map: (pos, mapping) => mapping.mapPos(pos, -1, MapMode.TrackAfter) ?? undefined,
});

const closer = new (class extends RangeValue {
  override startSide = 1;
  override endSide = -1;
})();

/**
 * The closing characters typing put in, each until the caret leaves its line: typing one of
 * them steps over it, where one that was there already gets another typed before it.
 */
const ownClosers = StateField.define<RangeSet<RangeValue>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    let closers = value.map(tr.changes);
    if (tr.selection) {
      const line = tr.state.doc.lineAt(tr.selection.main.head);
      closers = closers.update({ filter: (from) => from >= line.from && from <= line.to });
    }
    for (const effect of tr.effects) {
      if (effect.is(closerTyped)) {
        closers = closers.update({ add: [closer.range(effect.value, effect.value + 1)] });
      }
    }
    return closers;
  },
});

function ownCloserAt(state: EditorState, pos: number) {
  let found = false;
  state.field(ownClosers).between(pos, pos + 1, (from) => {
    if (from === pos) found = true;
  });
  return found;
}

type Typed = { changes?: ChangeSpec; range: SelectionRange; effects?: StateEffect<number> };

/** `open` and `close` around the caret at `pos`. */
const pairAt = (pos: number, open: string, close: string): Typed => ({
  changes: { from: pos, insert: open + close },
  effects: closerTyped.of(pos + open.length),
  range: EditorSelection.cursor(pos + open.length),
});

/** What typing `char` at `range` does beyond inserting it; null where it is only inserted. */
function typedAt(state: EditorState, range: SelectionRange, char: string): Typed | null {
  const close = CLOSERS[char];
  if (!range.empty) {
    if (close === undefined) return null;
    return {
      changes: [
        { from: range.from, insert: char },
        { from: range.to, insert: close },
      ],
      effects: closerTyped.of(range.to + char.length),
      range: EditorSelection.range(range.anchor + char.length, range.head + char.length),
    };
  }
  const pos = range.head;
  const next = state.sliceDoc(pos, pos + 1);
  // Stepped over without writing it again: the text is shared, and nothing in it changes.
  if (next === char && ownCloserAt(state, pos)) return { range: EditorSelection.cursor(pos + 1) };
  if (close === undefined || WRAP_ONLY.has(char)) return null;
  const spaceNext = next === "" || /\s/.test(next) || isUnspaced(next);
  if (close !== char)
    return spaceNext || CLOSED_BEFORE.includes(next) ? pairAt(pos, char, close) : null;

  if (next === char) return null;
  if (char === "`" && TWO_BACKTICKS.test(state.sliceDoc(Math.max(0, pos - 3), pos))) {
    return {
      changes: { from: pos, insert: `\`\n${continuationOf(state, pos)}${FENCE}` },
      range: EditorSelection.cursor(pos + 1),
    };
  }
  // After a word it closes or is an apostrophe; after itself it is a longer mark (`**`).
  const before = state.sliceDoc(Math.max(0, pos - 1), pos);
  const word = state.charCategorizer(pos)(before) === CharCategory.Word && !isUnspaced(before);
  const closes = before === char || word;
  return spaceNext && !closes ? pairAt(pos, char, close) : null;
}

/**
 * What typing `char` at the selections does where it is more than inserting it, as Obsidian's
 * auto-pairing; null where it is inserted as typed, by whoever asks, as any text longer than a
 * character is. `ownClosers` must be in `state`.
 *
 * - Around a selection, any of `CLOSERS` wraps it, the selection kept on its text.
 * - Before a closing character typing put in, that character steps over it.
 * - A bracket gets its closing one before a space, a line's end or one of `CLOSED_BEFORE`.
 * - A quote, `*`, `_` or a backtick gets a second one before a space or a line's end, unless a
 *   word or the same character is before it.
 * - A script with no spaces between words (`isUnspaced`) reads as a space on either side.
 * - A third backtick makes the three a fence and closes it on the next line, which starts as
 *   the caret's line goes on (`continuationOf`), wherever on the line it is typed.
 */
export function typedPair(state: EditorState, char: string): Transaction | null {
  let inserted = false;
  const spec = state.changeByRange((range) => {
    const typed = typedAt(state, range, char);
    inserted ||= !typed;
    return typed ?? { range };
  });
  return inserted ? null : state.update(spec, { scrollIntoView: true, userEvent: "input.type" });
}

/**
 * Backspace with every caret between a character and its closing one (`CLOSERS`, but those
 * that only wrap), whoever typed them: deletes both. False elsewhere.
 */
export const deletePair: Command = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const paired = ({ empty, head }: SelectionRange) => {
    const open = state.sliceDoc(Math.max(0, head - 1), head);
    return empty && !WRAP_ONLY.has(open) && CLOSERS[open] === state.sliceDoc(head, head + 1);
  };
  if (!state.selection.ranges.every(paired)) return false;
  const spec = state.changeByRange(({ head }) => ({
    changes: { from: head - 1, to: head + 1 },
    range: EditorSelection.cursor(head - 1),
  }));
  dispatch(state.update(spec, { scrollIntoView: true, userEvent: "delete.backward" }));
  return true;
};

const pairTyped = EditorView.inputHandler.of((view, from, to, insert) => {
  // Android holds a composition open on the word at the caret; only one that has changed the
  // text is an IME's, whose characters aren't typed yet.
  const composing = onAndroid() ? view.composing : view.compositionStarted;
  const { main } = view.state.selection;
  if (composing || view.state.readOnly || from !== main.from || to !== main.to) return false;
  const tr = typedPair(view.state, insert);
  if (tr) view.dispatch(tr);
  return tr !== null;
});

/** Typing that closes brackets, quotes, Markdown's marks and fences (`typedPair`). */
export const autoPair: Extension = [ownClosers, pairTyped];
