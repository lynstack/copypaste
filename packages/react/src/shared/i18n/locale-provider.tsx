"use client";

import { createContext, use, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { clientConfig, siteRoot } from "#/shared/config";
import { FALLBACK_LOCALE, isLocale, LOCALE_COOKIE, LOCALE_PARAM, type Locale } from "./locale";
import { say as resolve, type Message } from "./message";
import { MESSAGES, type Messages } from "./messages";

type LocaleState = { locale: Locale; setLocale: (locale: Locale) => void };

const ONE_YEAR_S = 60 * 60 * 24 * 365;

// The language picked in this page load. It outranks the server's: a page the router cached
// before the switch still carries the language it was rendered in.
let picked: Locale | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setLocale(next: Locale) {
  const path = siteRoot(clientConfig().basePath);
  document.cookie = `${LOCALE_COOKIE}=${next}; path=${path}; max-age=${ONE_YEAR_S}; samesite=lax`;
  picked = next;
  for (const listener of listeners) listener();
}

const LocaleContext = createContext<LocaleState>({ locale: FALLBACK_LOCALE, setLocale });

/**
 * The page's language, from the server's choice until the reader picks one. Picking changes every
 * word on screen at once, without a reload that would cost an encrypted clip its key, and keeps
 * the choice in a cookie for the next page the server renders.
 */
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const current = useSyncExternalStore(
    subscribe,
    () => picked ?? locale,
    () => locale,
  );
  // A link that names its language (`?lang=vi`, from a search engine) is a choice: it is kept,
  // and leaves the URL, so a later switch isn't undone by the next reload.
  useEffect(() => {
    const url = new URL(window.location.href);
    const named = url.searchParams.get(LOCALE_PARAM);
    if (!isLocale(named)) return;
    setLocale(named);
    url.searchParams.delete(LOCALE_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }, []);
  // The root layout renders `<html lang>` in the server's language; the reader's choice wins.
  useEffect(() => {
    document.documentElement.lang = current;
  });
  return <LocaleContext value={{ locale: current, setLocale }}>{children}</LocaleContext>;
}

export function useLocale(): LocaleState {
  return use(LocaleContext);
}

/** The catalog of the page's language. */
export function useMessages(): Messages {
  return MESSAGES[use(LocaleContext).locale];
}

/** Resolves a Message held elsewhere (a notice, a refusal) in the page's language. */
export function useSay(): (message: Message) => string {
  const { locale } = use(LocaleContext);
  return (message) => resolve(message, locale);
}

/** Forgets the language picked in this page load; for tests, which share one module. */
export function forgetPickedLocale() {
  picked = null;
}
