import { expect, it } from "vitest";
import { stopDate } from "./stop-date.ts";

it("stops the date while timers run on", async () => {
  stopDate();
  const stopped = Date.now();
  const started = performance.now();
  // Two milliseconds at least, so a date still running would have moved.
  while (performance.now() - started < 2) await new Promise((done) => setTimeout(done, 1));
  expect(Date.now()).toBe(stopped);
});
