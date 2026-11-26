import { describe, expect, it } from "vitest";
import { backoffDelay } from "./backoff.ts";

const limits = { baseMs: 1_000, maxMs: 8_000 };

describe("backoffDelay", () => {
  it("doubles with each attempt up to the cap", () => {
    const ceilings = [0, 1, 2, 3, 4, 10].map((n) => backoffDelay(n, limits, () => 1));
    expect(ceilings).toEqual([1_000, 2_000, 4_000, 8_000, 8_000, 8_000]);
  });

  it("spreads each wait over the upper half of its ceiling", () => {
    expect(backoffDelay(2, limits, () => 0)).toBe(2_000);
    expect(backoffDelay(2, limits, () => 0.5)).toBe(3_000);
  });
});
