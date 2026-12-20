import { expect, it, vi } from "vitest";
import { fastestInTurn } from "./fastest.ts";

it("answers each work's fastest run, taken in turn, and what the work's fastest returned", () => {
  // The CPU time of each run, the work's and the baseline's in turn: work 5, 2, 7, 9, 4 ms;
  // baseline 3, 8, 1, 6, 9 ms, 1 ms of each the system's.
  const ms = [5, 3, 2, 8, 7, 1, 9, 6, 4, 9];
  vi.spyOn(process, "threadCpuUsage").mockImplementation((before) =>
    before ? { user: ((ms.shift() ?? Infinity) - 1) * 1000, system: 1000 } : { user: 0, system: 0 },
  );
  const order: string[] = [];
  let run = 0;
  const result = fastestInTurn(
    () => {
      order.push("work");
      return ++run;
    },
    () => order.push("baseline"),
  );
  expect(result).toEqual({ ms: 2, baselineMs: 1, value: 2 });
  expect(order).toEqual(Array.from({ length: 5 }, () => ["work", "baseline"]).flat());
});
