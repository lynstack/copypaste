import { expect, it, vi } from "vitest";
import { fastestInTurn } from "./fastest.ts";

/**
 * A CPU clock that moves only as `spend` is called, and shows the time spent in whole steps of
 * `stepMs`, a quarter of it the system's.
 */
function fakeCpuClock(stepMs: number) {
  let spentUs = 0;
  vi.spyOn(process, "threadCpuUsage").mockImplementation((before) => {
    const shown = Math.floor(spentUs / (stepMs * 1000)) * stepMs * 1000;
    return {
      user: shown * 0.75 - (before?.user ?? 0),
      system: shown * 0.25 - (before?.system ?? 0),
    };
  });
  return { spend: (ms: number) => void (spentUs += ms * 1000) };
}

it("answers each work's fastest run, taken in turn, and what the work's fastest returned", () => {
  const { spend } = fakeCpuClock(1);
  const workMs = [50, 20, 70, 90, 40];
  const baselineMs = [30, 80, 10, 60, 90];
  const order: string[] = [];
  let run = 0;
  const result = fastestInTurn(
    () => {
      order.push("work");
      spend(workMs[run] ?? Infinity);
      return ++run;
    },
    () => {
      order.push("baseline");
      spend(baselineMs.shift() ?? Infinity);
    },
  );
  expect(result).toEqual({ ms: 20, baselineMs: 10, value: 2 });
  expect(order).toEqual(Array.from({ length: 5 }, () => ["work", "baseline"]).flat());
});

it("times works shorter than a step of the CPU clock", () => {
  const { spend } = fakeCpuClock(4);
  const result = fastestInTurn(
    () => spend(0.5),
    () => spend(0.25),
  );
  expect(result).toEqual({ ms: 0.5, baselineMs: 0.25, value: undefined });
});
