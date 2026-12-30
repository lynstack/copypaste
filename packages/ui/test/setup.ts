import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { readyAnnouncer, takeAnnouncerOut } from "../src/testing/announcer.ts";

beforeEach(readyAnnouncer);

// Unmount rendered components between tests (only does anything in jsdom tests).
afterEach(() => {
  cleanup();
  takeAnnouncerOut();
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
