import { vi } from "vitest";

/**
 * What `read` gives with no `process`, as in a browser. `process` comes back before it returns:
 * the test worker's own teardown needs it.
 */
export function withoutProcess<T>(read: () => T): T {
  vi.stubGlobal("process", undefined);
  try {
    return read();
  } finally {
    vi.unstubAllGlobals();
  }
}
