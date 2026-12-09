"use client";

import { type FocusEvent, useLayoutEffect, useRef } from "react";

/**
 * Keeps focus in a container when the element holding it leaves the page (a row removed, a form
 * closed as its change is made): after the render that removed it, focus goes to `fallback()`,
 * never to the body, also when the element was disabled before it left. Spread the returned
 * handlers on the container. Focus the user moves out of the container themselves is left where
 * they put it.
 */
export function useFocusFallback(fallback: () => HTMLElement | null) {
  const lastFocused = useRef<Element | null>(null);
  // Every render: whatever the container shows may have taken the focused element away.
  useLayoutEffect(() => {
    if (lastFocused.current?.isConnected !== false) return;
    lastFocused.current = null;
    const active = document.activeElement;
    if (!active || active === document.body) fallback()?.focus();
  });
  return {
    onFocus: (e: FocusEvent) => {
      lastFocused.current = e.target;
    },
    onBlur: (e: FocusEvent) => {
      // A browser also blurs an element as it is removed, or disabled (a button whose work is in
      // flight, which may then remove it).
      const takenAway = !e.target.isConnected || e.target.matches(":disabled");
      const movedOutByUser = !takenAway && !e.currentTarget.contains(e.relatedTarget);
      if (movedOutByUser) lastFocused.current = null;
    },
  };
}
