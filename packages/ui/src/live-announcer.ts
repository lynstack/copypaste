import { useEffect, useRef } from "react";

/**
 * Marks the announcer: a modal dialog's `ariaHidden` (zag's) spares a child of `body` so marked,
 * so what it says is read while a sheet hides the page from screen readers.
 */
export const LIVE_ANNOUNCER_ATTRIBUTE = "data-live-announcer";

/** How words are read: `assertive` interrupts (an error), `polite` waits for a pause. */
export type Politeness = "assertive" | "polite";

/** How long words said stay in the announcer, read by then, before they are taken out. */
export const ANNOUNCED_FOR_MS = 7_000;

const VISUALLY_HIDDEN: Partial<CSSStyleDeclaration> = {
  position: "absolute",
  width: "1px",
  height: "1px",
  padding: "0",
  margin: "-1px",
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: "0",
};

/** The announcer's root, while in the document, and its log region of each politeness. */
let announcer: { root: HTMLElement; regions: Record<Politeness, HTMLElement> } | null = null;

/** A log region read as `politeness`: only what is added to it. */
function logRegion(politeness: Politeness): HTMLElement {
  const region = document.createElement("div");
  region.setAttribute("role", "log");
  region.setAttribute("aria-live", politeness);
  region.setAttribute("aria-relevant", "additions");
  return region;
}

/**
 * Puts the announcer in `body`, once (again once taken out), its regions there before anything is
 * said, as screen readers may skip a region inserted along with its words; returns its regions.
 */
export function mountAnnouncer(): Record<Politeness, HTMLElement> {
  if (announcer?.root.isConnected) return announcer.regions;
  const root = document.createElement("div");
  root.setAttribute(LIVE_ANNOUNCER_ATTRIBUTE, "");
  Object.assign(root.style, VISUALLY_HIDDEN);
  const regions = { assertive: logRegion("assertive"), polite: logRegion("polite") };
  root.append(regions.assertive, regions.polite);
  document.body.append(root);
  announcer = { root, regions };
  return regions;
}

/**
 * Reads `words` to screen readers, wherever focus is and whatever a dialog hides; none (empty or
 * null) reads nothing. Mount the announcer first (`mountAnnouncer`, as `useAnnouncement` and
 * `Notices` do as they mount): words in regions made along with them may go unread.
 */
export function announce(words: string | null, politeness: Politeness): void {
  const region = mountAnnouncer()[politeness];
  if (!words) return;
  const line = document.createElement("div");
  line.textContent = words;
  region.append(line);
  setTimeout(() => line.remove(), ANNOUNCED_FOR_MS);
}

const NOTHING_YET = Symbol("nothing yet");

/**
 * Reads `words` when `key` (the words, unless given) changes to another value, none while
 * empty: a status a component shows, read wherever it is, a modal dialog over the page or not.
 * Not on the first render, as a live region doesn't read what it holds when it appears, unless
 * `onMount` says the words come with the component (a message), read only if the announcer was
 * there already (`announce`); nor again when a page React's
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
    document.querySelectorAll(`[${LIVE_ANNOUNCER_ATTRIBUTE}] [aria-live="${politeness}"] > *`),
    (line) => line.textContent,
  );
