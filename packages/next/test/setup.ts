import { setClientConfig } from "@copypaste/react/shared/config";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

// Every test starts on the config a host gives with no live sync set up, the API at `/api`.
beforeEach(() => setClientConfig({ basePath: "" }));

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
