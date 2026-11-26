import { afterEach, vi } from "vitest";

// Each test starts on real timers and the real clock, whatever an earlier one faked: a clock
// left frozen makes the next test's times equal, and a shuffled order hides which test froze it.
afterEach(() => {
  vi.useRealTimers();
});
