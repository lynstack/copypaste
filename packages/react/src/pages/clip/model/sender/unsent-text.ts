"use client";

import { useEffect, useSyncExternalStore } from "react";
import { type HeldLink, holderLinkPath } from "#/entities/clip";
import { randomUuid } from "#/shared/lib";
import { WORDS_SEPARATOR } from "../text/rescued";
import { keepDrafts, takeDrafts } from "../text/unsaved-draft";

// The text typed for each write-only link and not sent yet, by the link's secret: the tab's, so a
// page mounted beside another of the same link (a language switch) shows and changes the same text.
const texts = new Map<string, string>();
const listeners = new Set<() => void>();

/** Under which this page load's unsent text is kept among those the tab stored for the link. */
const KEEPER = randomUuid();

const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => void listeners.delete(heard);
};

/** Sets the text the tab holds unsent for the link `secret`, telling every page that shows it. */
function setUnsentText(secret: string, text: string) {
  if (text === "") texts.delete(secret);
  else texts.set(secret, text);
  for (const heard of listeners) heard();
}

/** Forgets every link's unsent text, as a new tab holds none. */
export function forgetUnsentTexts() {
  texts.clear();
}

/** The name the link's unsent text is stored under: the link itself, which names no clip. */
const storedUnder = (link: HeldLink) => holderLinkPath("write", link);

/**
 * Keeps the link's unsent text in the tab's storage, in place of what this page load kept before
 * (none: nothing kept). Only an unencrypted clip's: text meant for an encrypted clip never goes to
 * storage as written, and its sender holds no key to seal it under.
 */
function keep(link: HeldLink) {
  if (link.encrypted) return;
  const words = texts.get(link.secret) ?? "";
  const drafts = words.trim() === "" ? [] : [{ lock: null, item: { words } }];
  keepDrafts(storedUnder(link), KEEPER, drafts);
}

/**
 * The text typed for the write-only link `secret` and not sent yet, and what sets it: held by the
 * tab for every page of the link, and, for a link that says its clip isn't encrypted, kept in the
 * tab's storage while the page is hidden, so a tab the browser discarded shows it again once
 * loaded, until it is sent or cleared. An encrypted clip's is held in memory alone (`keep`).
 */
export function useUnsentText({ secret, encrypted }: HeldLink): [string, (text: string) => void] {
  const text = useSyncExternalStore(
    subscribe,
    () => texts.get(secret) ?? "",
    () => "",
  );

  useEffect(() => {
    const link = { secret, encrypted };
    // What an earlier load of this tab kept, unless this one typed since.
    const kept = encrypted ? [] : takeDrafts(storedUnder(link));
    const words = kept.flatMap((d) => (d.lock === null && "words" in d.item ? [d.item.words] : []));
    if (words.length > 0 && !texts.has(secret)) setUnsentText(secret, words.join(WORDS_SEPARATOR));
    const keepNow = () => keep(link);
    const keepWhenHidden = () => {
      if (document.visibilityState === "hidden") keepNow();
    };
    document.addEventListener("visibilitychange", keepWhenHidden);
    window.addEventListener("pagehide", keepNow);
    return () => {
      document.removeEventListener("visibilitychange", keepWhenHidden);
      window.removeEventListener("pagehide", keepNow);
    };
  }, [secret, encrypted]);

  const set = (next: string) => {
    setUnsentText(secret, next);
    // Sent, or cleared: what a hide kept of it is no longer unsent.
    if (next === "") keep({ secret, encrypted });
  };
  return [text, set];
}
