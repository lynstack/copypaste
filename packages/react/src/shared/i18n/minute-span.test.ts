import { describe, expect, it } from "vitest";
import { minuteSpan } from "./minute-span";

describe("minuteSpan", () => {
  it.each([
    [15, { count: 15, unit: "minute" }],
    [90, { count: 90, unit: "minute" }],
    [60, { count: 1, unit: "hour" }],
    [1500, { count: 25, unit: "hour" }],
    [1440, { count: 1, unit: "day" }],
    [10080, { count: 7, unit: "day" }],
  ])("puts %i minutes in its largest whole unit", (minutes, span) => {
    expect(minuteSpan(minutes)).toEqual(span);
  });
});
