import type { Message } from "#/shared/i18n";
import type { SealedCopy } from "./sealed-copy";

/**
 * How a piece of words given up is stored in the tab's drafts: in plain ("plain"), being typed in
 * plain, even on a clip encrypted elsewhere since, until this tab encrypts it
 * (`WordRescue.sealEarlier`); as a copy sealed under the key it was typed under, or this tab's
 * once its encryption lands, for a tab without it; or not at all (null).
 */
export type StoredAs = "plain" | SealedCopy | null;

/** A piece of the words offered to copy, as it was given up. */
export type RescuedPiece = { words: string; storedAs: StoredAs };

/** Words offered to copy, piece by piece, saying `reason`. */
export type Rescued = { reason: Message; pieces: readonly RescuedPiece[] };

/** Between pieces of words joined for copying. */
export const WORDS_SEPARATOR = "\n\n";

/** `words` offered to copy saying `reason`, as one piece. */
export function rescue(words: string, reason: Message, storedAs: StoredAs): Rescued {
  return { reason, pieces: [{ words, storedAs }] };
}

/** The words `rescued` offers, joined as they are copied. */
export function rescuedWords(rescued: Rescued): string {
  return rescued.pieces.map((piece) => piece.words).join(WORDS_SEPARATOR);
}

/** `later` added after `earlier`, under the later reason, each piece stored as it was. */
export function joinWords(earlier: Rescued | null, later: Rescued): Rescued {
  if (!earlier) return later;
  return { reason: later.reason, pieces: [...earlier.pieces, ...later.pieces] };
}
