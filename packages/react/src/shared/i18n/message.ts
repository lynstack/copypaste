import type { Locale } from "./locale";
import { MESSAGES, type Messages } from "./messages";

/**
 * Words picked from the catalogs, held unresolved, so whatever shows them speaks the language
 * of the moment: `(m) => m.api.offline`.
 */
export type Message = (m: Messages) => string;

/**
 * Words a component holds in state to show, null for none. In an object: React would call a
 * `Message` given to `setState` as an updater.
 */
export type ShownWords = { words: Message } | null;

export function say(message: Message, locale: Locale): string {
  return message(MESSAGES[locale]);
}

/**
 * Words from outside the catalogs (a name, a reason from elsewhere), the same in every language.
 */
export function verbatim(words: string): Message {
  return () => words;
}

/** A failure whose words can be shown to the person it happened to. */
export class ShownError extends Error {
  constructor(readonly words: Message) {
    super(say(words, "en"));
  }
}
