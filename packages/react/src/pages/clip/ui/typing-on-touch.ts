"use client";

import { useSyncExternalStore } from "react";

/** A screen worked by touch, whose keyboard opens over the page while a text field holds focus. */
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
  document.addEventListener("focusin", onChange);
  document.addEventListener("focusout", onChange);
  return () => {
    document.removeEventListener("focusin", onChange);
    document.removeEventListener("focusout", onChange);
  };
}

const typingOnTouch = () =>
  (window.matchMedia?.(TOUCH).matches ?? false) && holdsTyping(document.activeElement);

/**
 * Whether the person is typing on a touch screen, where its keyboard takes the bottom of the
 * screen: what is fixed there (the clip's bottom bar) leaves the text the room. False on the
 * server.
 */
export function useTypingOnTouch(): boolean {
  return useSyncExternalStore(subscribe, typingOnTouch, () => false);
}
