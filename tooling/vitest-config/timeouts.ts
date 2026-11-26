import { vi } from "vitest";

/** A timeout signal the code under test made with `AbortSignal.timeout`: its wait, and itself. */
export type MadeTimeout = { ms: number; signal: AbortSignal };

/**
 * Records each `AbortSignal.timeout` the code makes from now on, handing it a signal that never
 * aborts by itself: fake timers don't reach the platform's own, so a test checks which wait a
 * request got, and that its `fetch` was handed that signal.
 */
export function recordTimeouts(): MadeTimeout[] {
  const made: MadeTimeout[] = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const { signal } = new AbortController();
    made.push({ ms, signal });
    return signal;
  });
  return made;
}
