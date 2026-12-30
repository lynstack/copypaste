"use client";

import { useSyncExternalStore } from "react";

type Keyboard = "apple" | "other";
const keyboardOf = (): Keyboard =>
  /Mac|iPhone|iPad/.test(navigator.userAgent) ? "apple" : "other";
const noop = () => () => {};

/** Each modifier as shortcuts name it (`Mod-`), as each keyboard spells it and ARIA names it. */
const MODIFIERS = {
  "Mod-": { apple: "⌘", other: "Ctrl+", aria: { apple: "Meta+", other: "Control+" } },
  "Alt-": { apple: "⌥", other: "Alt+", aria: { apple: "Alt+", other: "Alt+" } },
  "Shift-": { apple: "⇧", other: "Shift+", aria: { apple: "Shift+", other: "Shift+" } },
} as const;

/** The order each keyboard's menus list modifiers in: ⌥⇧⌘ on Apple's, Ctrl+Alt+Shift+ else. */
const ORDER: Record<Keyboard, readonly (keyof typeof MODIFIERS)[]> = {
  apple: ["Alt-", "Shift-", "Mod-"],
  other: ["Mod-", "Alt-", "Shift-"],
};

/**
 * A shortcut as the person's keyboard spells it (`Mod-Shift-x` reads ⇧⌘X or Ctrl+Shift+X, a
 * named key as it is: `Shift-Tab` reads ⇧Tab), and as `aria-keyshortcuts` names it.
 */
export function useShortcut(key: string) {
  const kind = useSyncExternalStore<Keyboard>(noop, keyboardOf, () => "other");
  const last = key.slice(key.lastIndexOf("-") + 1);
  const held = ORDER[kind].filter((modifier) => key.includes(modifier));
  const drawn = last.length === 1 ? last.toUpperCase() : last;
  return {
    /** Each key as it is printed, for a `shortcut` of a button. */
    keys: [...held.map((m) => MODIFIERS[m][kind].replace("+", "")), drawn],
    words:
      held.map((m) => MODIFIERS[m][kind]).join("") +
      (last.length === 1 ? last.toUpperCase() : last),
    aria: held.map((m) => MODIFIERS[m].aria[kind]).join("") + last,
  };
}
