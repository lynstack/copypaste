import { expect, it } from "vitest";
import { recordTimeouts } from "./timeouts.ts";

it("records each timeout made, handing out a signal that never aborts by itself", () => {
  const made = recordTimeouts();
  const first = AbortSignal.timeout(5);
  const second = AbortSignal.timeout(7);
  expect(made.map(({ ms }) => ms)).toEqual([5, 7]);
  expect(made[0]?.signal).toBe(first);
  expect(made[1]?.signal).toBe(second);
  expect(made.map(({ signal }) => signal.aborted)).toEqual([false, false]);
});
