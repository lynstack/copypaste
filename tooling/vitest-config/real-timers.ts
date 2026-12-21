import { afterEach, vi } from "vitest";

/** Past one frame of jsdom's, which it runs 1000 / 60 ms after one is asked for. */
const FRAME_MS = 17;

// Each test starts on real timers and the real clock, whatever an earlier one faked: a clock
// left frozen makes the next test's times equal, and a shuffled order hides which test froze it.
// jsdom runs its frames on one `setTimeout`, and asks for no other while it waits: left on a
// faked clock, that frame never comes, nor any frame of the tests after it, so it is run first.
afterEach(() => {
  if (vi.isFakeTimers() && "document" in globalThis) vi.advanceTimersByTime(FRAME_MS);
  vi.useRealTimers();
});
