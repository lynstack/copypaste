import { expect, it } from "vitest";
import { DEFAULT_LOCALE, LOCALES } from "./locales.ts";

it("speaks English by default, among the languages it speaks", () => {
  expect(LOCALES).toEqual(["en", "vi"]);
  expect(DEFAULT_LOCALE).toBe("en");
});
