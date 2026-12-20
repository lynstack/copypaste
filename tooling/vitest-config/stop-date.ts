import { vi } from "vitest";

/**
 * Stops `Date` until the test ends (`real-timers`), leaving timers real. CodeMirror parses for
 * at most some 20 ms of `Date.now` at a time and keeps the tree cut short, so on a loaded machine
 * even a short text can go partly unparsed: a test that reads what is parsed stops it first.
 */
export function stopDate(): void {
  vi.useFakeTimers({ toFake: ["Date"] });
}
