import { describe, expect, it } from "vitest";
import { avatar } from "./avatar.tsx";
import { badgeVariants } from "./badge.tsx";
import { banner } from "./banner.tsx";
import { buttonVariants } from "./button.tsx";
import { cardVariants } from "./card.ts";
import { copyLabel } from "./copy-button.tsx";
import { inputVariants } from "./input.ts";
import { noticeStack, toast } from "./notices.tsx";
import { reveal } from "./reveal.tsx";
import { segmentedItem, segmentedLabel, segmentedTrack } from "./segmented-control.tsx";
import { sheetHeader } from "./sheet.tsx";
import { skeletonVariants } from "./skeleton.ts";
import { screenIcon } from "./status-screen.tsx";
import {
  summaryRowBlock,
  summaryRowChevron,
  summaryRowIcon,
  summaryRowTitle,
  summaryRowLine,
} from "./summary-rows.tsx";
import { switchThumb, switchTrack } from "./switch.tsx";
import { recipeConflicts } from "./testing/recipe-conflicts.ts";
import { unlistedRecipes } from "./testing/unlisted-recipes.ts";

const RECIPES = {
  avatar,
  badgeVariants,
  banner,
  buttonVariants,
  cardVariants,
  copyLabel,
  inputVariants,
  noticeStack,
  toast,
  reveal,
  screenIcon,
  segmentedItem,
  segmentedLabel,
  segmentedTrack,
  sheetHeader,
  skeletonVariants,
  summaryRowBlock,
  summaryRowChevron,
  summaryRowIcon,
  summaryRowTitle,
  summaryRowLine,
  switchThumb,
  switchTrack,
};

describe("shared recipes", () => {
  it("lists every recipe the library defines", () => {
    expect(unlistedRecipes(import.meta.dirname)).toEqual([]);
  });

  it.each(Object.entries(RECIPES))("%s sets each property in one place", async (_, recipe) => {
    expect(await recipeConflicts(recipe)).toEqual([]);
  });
});
