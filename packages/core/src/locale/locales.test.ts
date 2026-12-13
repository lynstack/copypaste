import { expect, it } from "vitest";
import { FALLBACK_LOCALE, LOCALES } from "./locales.ts";

it("speaks English by default, among the languages it speaks", () => {
  expect(LOCALES).toEqual(["en", "vi"]);
  expect(FALLBACK_LOCALE).toBe("en");
});
