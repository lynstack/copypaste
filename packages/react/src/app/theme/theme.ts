import { appStorageKey } from "#/shared/lib";

export const THEME_CHOICES = ["light", "dark", "system"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

/** Where this browser keeps the person's choice; "system" is kept as no entry. */
export const THEME_STORAGE_KEY = appStorageKey("theme");

/**
 * The browser chrome's color (e.g. the mobile address bar) in each theme: the values of the
 * `--background` token, which a meta can't read from CSS (a test keeps them equal).
 */
export const THEME_COLORS = { light: "#f8f9fd", dark: "#0c0d1b" };

/**
 * The only theme-color meta, set by this module. Not metadata: React would claim this element for
 * a server-rendered meta of the same color and remove it on the next navigation.
 */
const THEME_COLOR_META_ID = "theme-color";

/**
 * Puts the `dark` class on `<html>` for "dark", or for no choice on a dark system, and colors the
 * browser chrome to match. Unless given a choice, reads the stored one. Self-contained: the inline
 * script runs its source text.
 */
function syncTheme(
  storageKey: string,
  metaId: string,
  colors: { light: string; dark: string },
  given?: string | null,
): void {
  let choice = given ?? null;
  if (given === undefined) {
    try {
      choice = localStorage.getItem(storageKey);
    } catch {
      // Storage blocked (site data off): follow the system.
    }
  }
  const dark =
    choice === "dark" ||
    (choice !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  let meta = document.getElementById(metaId);
  if (!meta) {
    meta = document.createElement("meta");
    meta.id = metaId;
    meta.setAttribute("name", "theme-color");
    document.head.prepend(meta);
  }
  meta.setAttribute("content", dark ? colors.dark : colors.light);
}

/** Applies the current choice to the page. */
export const applyTheme = () =>
  syncTheme(THEME_STORAGE_KEY, THEME_COLOR_META_ID, THEME_COLORS, currentThemeChoice());

/** Runs in `<head>` before the first paint, so a dark page never flashes light. */
export const THEME_SCRIPT = `(${syncTheme.toString()})(${[THEME_STORAGE_KEY, THEME_COLOR_META_ID, THEME_COLORS].map((arg) => JSON.stringify(arg)).join()})`;

const listeners = new Set<() => void>();

function isChoice(value: string | null): value is ThemeChoice {
  return THEME_CHOICES.some((choice) => choice === value);
}

/** A choice this browser refused to store (blocked or full storage), kept for this page. */
let unstoredChoice: ThemeChoice | null = null;

/** The choice in effect on this page: one storage refused, else the stored one, else "system". */
export function currentThemeChoice(): ThemeChoice {
  if (unstoredChoice) return unstoredChoice;
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isChoice(value) ? value : "system";
  } catch {
    return "system";
  }
}

/** Stores the choice (for this page only if storage refuses it), applies it, tells subscribers. */
export function chooseTheme(choice: ThemeChoice): void {
  try {
    if (choice === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
    unstoredChoice = null;
  } catch {
    unstoredChoice = choice;
  }
  applyTheme();
  for (const listener of listeners) listener();
}

/**
 * Calls `onChange` when the choice changes here or in another tab, or when the system theme
 * changes; returns the unsubscribe.
 */
export function subscribeTheme(onChange: () => void): () => void {
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY && e.key !== null) return;
    // Another tab's stored choice is newer than one this tab couldn't store.
    unstoredChoice = null;
    onChange();
  };
  listeners.add(onChange);
  system.addEventListener("change", onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    system.removeEventListener("change", onChange);
    window.removeEventListener("storage", onStorage);
  };
}
