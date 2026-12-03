import { act } from "@testing-library/react";
import { type MockInstance, vi } from "vitest";

// The page's visibility, which decides when a tab keeps unsaved text and saves beside a
// running save.

let visibility: MockInstance<() => DocumentVisibilityState> | null = null;

/** Hides the page, as a phone does when its user switches apps, and tells the page. */
export const hidePage = () => setVisibility("hidden");

/** Shows the page again, and tells the page. */
export const showPage = () => setVisibility("visible");

/**
 * Gives the page its own visibility back, untold, as `setupClipEditorTests` does before it
 * closes a test's editors: closed while hidden, they would keep unsaved text for the next test.
 */
export function restoreVisibility() {
  visibility?.mockRestore();
  visibility = null;
}

function setVisibility(state: DocumentVisibilityState) {
  visibility ??= vi.spyOn(document, "visibilityState", "get");
  visibility.mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}
