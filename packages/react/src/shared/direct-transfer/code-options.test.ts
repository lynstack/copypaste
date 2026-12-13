import { describe, expect, it } from "vitest";
import { codeOptions } from "./send-transfer";

/** A `random` that gives `values` in turn. */
const giving =
  (...values: number[]) =>
  () => {
    const next = values.shift();
    if (next === undefined) throw new Error("Asked once too often");
    return next;
  };

describe("codeOptions", () => {
  it("draws two other six-digit codes, skipping the code itself, in an order drawn too", () => {
    // Draws: the code again (skipped), 42, 500000; then picks the 3rd, the 1st, the last left.
    const random = giving(0.123456, 0.000042, 0.5, 0.9, 0, 0);
    expect(codeOptions("123456", random)).toEqual(["500000", "123456", "000042"]);
  });
});
