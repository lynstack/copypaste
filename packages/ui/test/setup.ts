import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Unmount rendered components between tests (only does anything in jsdom tests).
afterEach(() => {
  cleanup();
});

// jsdom has no ResizeObserver, which Ark's positioning (Floating UI) watches; with no layout,
// nothing would ever resize.
if (typeof window !== "undefined") {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
