"use client";

import { type FocusEvent, useLayoutEffect, useRef } from "react";

/**
 * Keeps focus in a container when the element holding it leaves the page (a row removed, a form
 * closed as its change is made): after the render that removed it, focus goes to `fallback()`,
 * never to the body. Spread the returned handlers on the container. Focus the user moves out of
 * the container themselves is left where they put it.
 */
export function useFocusFallback(fallback: () => HTMLElement | null) {
  const lastFocused = useRef<Element | null>(null);
  // Every render: whatever the container shows may have taken the focused element away.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (lastFocused.current?.isConnected === false && (!active || active === document.body)) {
      lastFocused.current = null;
      fallback()?.focus();
    }
  });
  return {
    onFocus: (e: FocusEvent) => {
      lastFocused.current = e.target;
    },
    onBlur: (e: FocusEvent) => {
      // Focus moved on by the user, not taken away with a removed element.
      if (e.target.isConnected && !e.currentTarget.contains(e.relatedTarget)) {
        lastFocused.current = null;
      }
    },
  };
}
