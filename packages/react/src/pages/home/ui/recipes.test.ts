import { recipeConflicts } from "@copypaste/ui/testing";
import { describe, expect, it } from "vitest";
import { optionChip } from "./create-options";

describe("home page recipes", () => {
  it.each(Object.entries({ optionChip }))(
    "%s sets each property in one place",
    async (_, recipe) => {
      expect(await recipeConflicts(recipe)).toEqual([]);
    },
  );
});
