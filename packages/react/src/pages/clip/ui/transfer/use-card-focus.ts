"use client";

import { type RefObject, useEffect } from "react";

/**
 * The focus of a card over the page that asks the person something: `target` takes it as the card
 * shows, and again each time `step` changes; once the card leaves with focus in it, focus goes
 * back where it was before, if that is still on the page. Focus the person moved elsewhere stays.
 */
export function useCardFocus(target: RefObject<HTMLElement | null>, step: unknown = null) {
  // Declared first, so it reads the focus before the effect below moves it.
  useEffect(() => {
    const before = document.activeElement;
    return () => {
      // The card left with focus in it, which then fell to the body.
      const fell = document.activeElement === null || document.activeElement === document.body;
      if (fell && before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  useEffect(() => target.current?.focus(), [target, step]);
}
