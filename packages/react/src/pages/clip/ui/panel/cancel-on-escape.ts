/** Marks a form or group in which Escape cancels it, rather than closing what it sits in. */
const CANCELS_ON_ESCAPE = "data-cancels-on-escape";

/** Whether an Escape press belongs to a control that cancels on it, not to the sheet around it. */
export function escapeBelongsToControl(event: KeyboardEvent): boolean {
  return event.target instanceof Element && event.target.closest(`[${CANCELS_ON_ESCAPE}]`) !== null;
}

/**
 * Props that make Escape inside an element call `cancel`, rather than close what it sits in: its
 * mark, and a callback ref that listens for the key until React lets go of the element. None
 * while `cancel` is undefined.
 */
export function useCancelOnEscape(cancel: (() => void) | undefined) {
  if (!cancel) return {};
  return {
    [CANCELS_ON_ESCAPE]: "",
    ref: (element: HTMLElement | null) => {
      if (!element) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        cancel();
      };
      element.addEventListener("keydown", onKey);
      return () => element.removeEventListener("keydown", onKey);
    },
  };
}
