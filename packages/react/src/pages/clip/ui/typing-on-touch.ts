"use client";

import { useSyncExternalStore } from "react";

/**
 * A screen worked by touch, whose keyboard opens over the page while a text field holds focus:
 * Tailwind's `pointer-coarse:` in class names.
 */
const TOUCH = "(pointer: coarse)";

/** Whether focus is in something typed into: a field, or an editable text. */
const holdsTyping = (element: Element | null) =>
  element instanceof HTMLElement &&
  // By its attribute, which every browser reads alike, where `isContentEditable` isn't everywhere.
  (element.closest("[contenteditable]:not([contenteditable=false])") !== null ||
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement &&
      !["button", "checkbox", "radio"].includes(element.type)));

function subscribe(onChange: () => void) {
  // A tablet that takes a keyboard and a mouse, or puts them away, changes its pointer.
  const touch = window.matchMedia?.(TOUCH);
  touch?.addEventListener("change", onChange);
  document.addEventListener("focusin", onChange);
  document.addEventListener("focusout", onChange);
  // The page's own focus, which another app or the browser's address bar takes.
  window.addEventListener("focus", onChange);
  window.addEventListener("blur", onChange);
  return () => {
    touch?.removeEventListener("change", onChange);
    document.removeEventListener("focusin", onChange);
    document.removeEventListener("focusout", onChange);
    window.removeEventListener("focus", onChange);
    window.removeEventListener("blur", onChange);
  };
}

// The active element stays active while the page itself has no focus, its keyboard closed.
const typingOnTouch = () =>
  (window.matchMedia?.(TOUCH).matches ?? false) &&
  document.hasFocus() &&
  holdsTyping(document.activeElement);

/**
 * Whether the person is typing on a touch screen, where its keyboard takes the bottom of the
 * screen: what is fixed there (the clip's bottom bar) leaves the text the room. False while
 * the page has no focus (another app, the browser's address bar), and on the server.
 */
export function useTypingOnTouch(): boolean {
  return useSyncExternalStore(subscribe, typingOnTouch, () => false);
}

function subscribeViewport(onChange: () => void) {
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", onChange);
  viewport?.addEventListener("scroll", onChange);
  return () => {
    viewport?.removeEventListener("resize", onChange);
    viewport?.removeEventListener("scroll", onChange);
  };
}

/** How far the visual viewport's bottom sits above the layout's: the open keyboard, in px. */
const keyboardInset = () => {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  return Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
};

/**
 * How much of the screen's bottom a touch keyboard covers, in px, as the visual viewport says:
 * what sits over the keyboard is placed this far up. 0 on the server, and where the browser has
 * no visual viewport.
 */
export function useKeyboardInset(): number {
  return useSyncExternalStore(subscribeViewport, keyboardInset, () => 0);
}
