import { describe, expect, it } from "vitest";
import { isRecord } from "./is-record";

describe("isRecord", () => {
  it.each([
    ["an object", { a: 1 }, true],
    ["an empty object", {}, true],
    ["null", null, false],
    ["an array", [1], false],
    ["a string", "a", false],
    ["undefined", undefined, false],
  ])("answers %s", (_case, value, expected) => {
    expect(isRecord(value)).toBe(expected);
  });
});
