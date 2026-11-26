import { expect, it } from "vitest";
import { KEEP_UNDER_COVERAGE } from "./index.ts";

it.each([
  [98.83, 98.8],
  [95.65, 95.6],
  [92.69, 92.6],
  [100, 100],
  [0, 0],
])("keeps the threshold for %s%% coverage just under it, at %s", (coverage, threshold) => {
  expect(KEEP_UNDER_COVERAGE(coverage)).toBe(threshold);
});
