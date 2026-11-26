import { expect, it } from "vitest";
import { defined } from "./defined.ts";

it.each([0, "", null, false])("returns %j as it is", (value) => {
  expect(defined(value)).toBe(value);
});

it("fails the test naming what was missing, when it is undefined", () => {
  expect(() => defined(undefined, "the first save")).toThrow(
    "Expected the first save, got undefined",
  );
  expect(() => defined(undefined)).toThrow("Expected a value, got undefined");
});
