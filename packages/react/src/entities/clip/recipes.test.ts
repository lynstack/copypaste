import { recipeConflicts } from "@copypaste/ui/testing";
import { describe, expect, it } from "vitest";
import { passphraseActions, passphraseAdvice } from "./ui/new-passphrase";
import { openClipForm, openClipHint } from "./ui/open-clip-by-name";

describe("clip entity recipes", () => {
  it.each(Object.entries({ openClipForm, openClipHint, passphraseActions, passphraseAdvice }))(
    "%s sets each property in one place",
    async (_, recipe) => {
      expect(await recipeConflicts(recipe)).toEqual([]);
    },
  );
});
