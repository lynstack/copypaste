/** Whether to show a change without motion: asked for, or in a browser that can't say. */
export const prefersStill = (): boolean =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;

/**
 * Scrolls `element` into view, gliding unless `prefersStill`. `block`: where in the view it ends
 * up; "nearest" moves no more than it takes.
 */
export function scrollToShow(element: Element, block: ScrollLogicalPosition): void {
  element.scrollIntoView?.({ block, behavior: prefersStill() ? "auto" : "smooth" });
}
