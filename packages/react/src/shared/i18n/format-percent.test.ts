import { describe, expect, it } from "vitest";
import { formatPercent } from "./format-percent";

describe("formatPercent", () => {
  it.each([
    [0, "0%"],
    [42, "42%"],
    [100, "100%"],
  ])("writes %i hundredths as a share", (percent, expected) => {
    expect(formatPercent(percent, "en")).toBe(expected);
    expect(formatPercent(percent, "vi")).toBe(expected);
  });
});
