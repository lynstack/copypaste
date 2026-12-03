import type { Message } from "#/shared/i18n";
import type { SealedCopy } from "./sealed-copy";

/**
 * How a piece of rescued text is stored in the tab's drafts: as plaintext ("plain"), being typed
 * as plaintext, even on a clip encrypted elsewhere since, until this tab encrypts it
 * (`WordRescue.sealEarlier`); as a copy sealed under the key it was typed under, or this tab's
 * once its encryption commits, for a tab without it; or not at all (null).
 */
export type StoredAs = "plain" | SealedCopy | null;

/** A piece of the rescued text offered to copy, as it was rescued. */
export type RescuedPiece = { words: string; storedAs: StoredAs };

/** Rescued text offered to copy, piece by piece, saying `reason`. */
export type Rescued = { reason: Message; pieces: readonly RescuedPiece[] };

/** Between pieces of rescued text joined for copying. */
export const WORDS_SEPARATOR = "\n\n";

/** `words` offered to copy saying `reason`, as one piece. */
export function rescue(words: string, reason: Message, storedAs: StoredAs): Rescued {
  return { reason, pieces: [{ words, storedAs }] };
}

/** The text `rescued` offers, joined as it is copied. */
export function rescuedWords(rescued: Rescued): string {
  return rescued.pieces.map((piece) => piece.words).join(WORDS_SEPARATOR);
}

/** `later` added after `earlier`, under the later reason, each piece stored as it was. */
export function joinWords(earlier: Rescued | null, later: Rescued): Rescued {
  if (!earlier) return later;
  return { reason: later.reason, pieces: [...earlier.pieces, ...later.pieces] };
}
