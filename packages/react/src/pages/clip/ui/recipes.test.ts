import { recipeConflicts } from "@copypaste/ui/testing";
import { describe, expect, it } from "vitest";
import { checkWords } from "./check-for-changes";
import { editorText } from "./clip-text-field";
import { fileName } from "./files/file-row";
import { workspace } from "./layout";
import { remainingTime } from "./panel/countdown";
import { deleteFace } from "./panel/delete-clip";
import { passphraseForm } from "./panel/encryption-control";
import { qrCode } from "./panel/share-menu";

describe("clip page recipes", () => {
  it.each(
    Object.entries({
      checkWords,
      deleteFace,
      editorText,
      fileName,
      passphraseForm,
      qrCode,
      remainingTime,
      workspace,
    }),
  )("%s sets each property in one place", async (_, recipe) => {
    expect(await recipeConflicts(recipe)).toEqual([]);
  });
});
