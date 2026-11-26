import { expect, it, vi } from "vitest";
import { fastestInTurn } from "./fastest.ts";

it("answers each work's fastest run, taken in turn, and what the work's fastest returned", () => {
  // Start and end of each run, the work's and the baseline's in turn: work 5, 2, 7, 9, 4 ms;
  // baseline 3, 8, 1, 6, 9 ms.
  const ms = [5, 3, 2, 8, 7, 1, 9, 6, 4, 9];
  const clock = ms.flatMap((took, i) => [i * 10, i * 10 + took]);
  vi.spyOn(performance, "now").mockImplementation(() => clock.shift() ?? Infinity);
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
