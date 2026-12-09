import { setClientConfig } from "@copypaste/react/shared/config";
import { cleanup } from "@testing-library/react";
import type * as NextServer from "next/server";
import { afterEach, beforeEach, vi } from "vitest";

// Route handlers call `connection()` and `after()`, which need a Next.js request scope that unit
// tests lack: resolve the first immediately and run `after` work on the next tick.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  connection: async () => {},
  after: (task: () => unknown) => {
    setTimeout(() => void task(), 0);
  },
}));

// Every test starts on the config of a host that names no realtime driver, so runs without live
// sync, the API at `/api`.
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

// jsdom has no layout, so it leaves out Range's geometry, which CodeMirror measures text with.
if (typeof Range !== "undefined") {
  const range: Partial<Range> = Range.prototype;
  if (!range.getClientRects) {
    Object.assign(Range.prototype, {
      getClientRects: () => Object.assign([], { item: () => null }),
      getBoundingClientRect: () => new DOMRect(),
    });
  }
}
