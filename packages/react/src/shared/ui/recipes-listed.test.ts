import path from "node:path";
import { unlistedRecipes } from "@copypaste/ui/testing";
import { expect, it } from "vitest";

// Each slice lists its recipes in its own recipes.test.ts, which checks them for conflicts.
it("lists every recipe of the package in its slice's recipes.test.ts", () => {
  expect(unlistedRecipes(path.join(import.meta.dirname, "../.."))).toEqual([]);
});
