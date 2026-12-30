import { describe, expect, it } from "vitest";
import { copyLabel } from "./copy-button.tsx";
import { reveal } from "./reveal.tsx";
import {
  summaryRowBlock,
  summaryRowChevron,
  summaryRowIcon,
  summaryRowLine,
  summaryRowTitle,
} from "./summary-rows.tsx";
import { recipeConflicts } from "./testing/recipe-conflicts.ts";
import { unlistedRecipes } from "./testing/unlisted-recipes.ts";

const RECIPES = {
  copyLabel,
  reveal,
  summaryRowBlock,
  summaryRowChevron,
  summaryRowIcon,
  summaryRowLine,
  summaryRowTitle,
};

describe("shared recipes", () => {
  it("lists every recipe the library defines", () => {
    expect(unlistedRecipes(import.meta.dirname)).toEqual([]);
  });

  it.each(Object.entries(RECIPES))("%s sets each property in one place", async (_, recipe) => {
    expect(await recipeConflicts(recipe)).toEqual([]);
  });
});
