import { announce, mountAnnouncer, type Politeness } from "@lynstack/gom-react/announce";
import { useEffect, useRef } from "react";

const NOTHING_YET = Symbol("nothing yet");

/**
 * Reads `words` when `key` (the words, unless given) changes to another value, none while
 * empty: a status a component shows, read wherever it is, a modal dialog over the page or not.
 * Not on the first render, as a live region doesn't read what it holds when it appears, unless
 * `onMount` says the words come with the component (a message), read only if the announcer was
 * there already; nor again when a page React's
 * `Activity` hid shows again, unless they changed while it was hidden: then as it shows. A `key`
 * of its own reads equal words again (a device that left and came back).
 */
export function useAnnouncement(
  words: string,
  {
    politeness = "polite",
    key = words,
    onMount = false,
  }: { politeness?: Politeness; key?: unknown; onMount?: boolean } = {},
): void {
  const said = useRef<unknown>(NOTHING_YET);
  useEffect(() => {
    if (said.current === key) return;
    const first = said.current === NOTHING_YET;
    said.current = key;
    // There before the next words, so they are read; the first only if it was there already.
    if (first) mountAnnouncer();
    if ((!first || onMount) && words) announce(words, politeness);
  }, [key, words, politeness, onMount]);
}

/** The words the announcer holds of `politeness`, a line each: what tests check was read. */
export const announcedLines = (politeness: Politeness): string[] =>
  Array.from(
    document.querySelectorAll(`[data-gom-announcer="${politeness}"] > *`),
    (line) => line.textContent,
  );
