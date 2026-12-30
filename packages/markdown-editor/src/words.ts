import type { EditorState } from "@codemirror/state";

/**
 * A character of a script written with no spaces between its words, or of its punctuation: Han,
 * kana, Bopomofo, Thai, Lao, Khmer and Myanmar, and the full-width forms. Korean has spaces.
 */
const UNSPACED = String.raw`\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Bopo}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}\uff00-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65`;
const HAS_UNSPACED = new RegExp(`[${UNSPACED}]`, "u");
/** Characters of no such script, together. */
const SPACED_RUN = new RegExp(`[^${UNSPACED}]+`, "gu");

/** Whether any character of `text` is of a script with no spaces between words (`UNSPACED`). */
export const isUnspaced = (text: string) => HAS_UNSPACED.test(text);

/**
 * The word a caret at `pos` is on, either edge included; null on none. Where a script has no
 * spaces between words, what is a word can't be told, so there is none there but one of another
 * script or a number that `pos` is inside of, as in `我买了iPho|ne手机`.
 */
export function wordAt(state: EditorState, pos: number): { from: number; to: number } | null {
  const word = state.wordAt(pos);
  if (!word) return null;
  const text = state.sliceDoc(word.from, word.to);
  if (!isUnspaced(text)) return { from: word.from, to: word.to };
  for (const { 0: run, index } of text.matchAll(SPACED_RUN)) {
    const from = word.from + index;
    const to = from + run.length;
    if (from < pos && pos < to) return { from, to };
  }
  return null;
}
