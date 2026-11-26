/** UTF-8 bytes of `text`: the unit of a site's `maxTextBytes`. */
export function textBytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Whether `text` fits in `maxBytes`, a site's `maxTextBytes`: the plaintext, encrypted or not. */
export function textFits(text: string, maxBytes: number): boolean {
  // A UTF-16 code unit takes 1 to 3 UTF-8 bytes, so most texts need no encoding to decide.
  if (text.length * 3 <= maxBytes) return true;
  if (text.length > maxBytes) return false;
  return textBytes(text) <= maxBytes;
}

/**
 * Whether pasting `pasted` over the `[start, end)` selection of `text` is what takes it over
 * `maxBytes`: it fits without the paste, and not with it.
 */
export function pasteOverflows(
  text: string,
  [start, end]: readonly [number, number],
  pasted: string,
  maxBytes: number,
): boolean {
  const before = text.slice(0, start);
  const after = text.slice(end);
  return textFits(before + after, maxBytes) && !textFits(before + pasted + after, maxBytes);
}

/** A character no text a clip stores may hold: NUL, or half of a UTF-16 surrogate pair. */
const UNSTORABLE_CHAR = /[\0\p{Cs}]/u;
const EACH_UNSTORABLE_CHAR = new RegExp(UNSTORABLE_CHAR, "gu");

/**
 * Whether the database can store `text` as a clip's text: it holds no NUL and no lone half of a
 * surrogate pair, which Postgres's `text` refuses, even in an encrypted clip, which may be
 * decrypted later. Every other character is stored as it is.
 */
export const isStorableText = (text: string) => !UNSTORABLE_CHAR.test(text);

/**
 * `text` with each character `isStorableText` refuses replaced by U+FFFD, which shows where it was;
 * the text keeps its length in UTF-16 units, so positions in it stay where they were.
 */
export const replaceUnstorableText = (text: string) => text.replace(EACH_UNSTORABLE_CHAR, "\uFFFD");

/** `text` without each character `isStorableText` refuses, as a whole save removes them. */
export const removeUnstorableText = (text: string) => text.replace(EACH_UNSTORABLE_CHAR, "");

/** Where in `text` each character `isStorableText` refuses is, in UTF-16 units, first to last. */
export const unstorableAt = (text: string): number[] =>
  Array.from(text.matchAll(EACH_UNSTORABLE_CHAR), (match) => match.index);
