import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { LIVE_ANNOUNCER_ATTRIBUTE } from "../src/live-announcer.ts";

// Unmount rendered components between tests (only does anything in jsdom tests).
afterEach(() => {
  cleanup();
  // The live announcer outlives the components that spoke through it; each test starts without.
  if (typeof document !== "undefined") {
    document.querySelectorAll(`[${LIVE_ANNOUNCER_ATTRIBUTE}]`).forEach((el) => el.remove());
  }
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
