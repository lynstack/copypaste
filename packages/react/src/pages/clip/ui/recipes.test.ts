import { recipeConflicts } from "@copypaste/ui/testing";
import { describe, expect, it } from "vitest";
import { checkWords } from "./check-for-changes";
import { editorText } from "./clip-text-field";
import { fileName } from "./files/file-row";
import { settingChip } from "./header-settings";
import { workspace } from "./layout";
import { remainingTime } from "./panel/countdown";
import { passphraseForm } from "./panel/encryption-control";
import { expiryCard } from "./panel/expiry-card";
import { qrCode } from "./panel/share-menu";
import { rowIcon } from "./transfer/transfer-row";

describe("clip page recipes", () => {
  it.each(
    Object.entries({
      checkWords,
      editorText,
      expiryCard,
      fileName,
      passphraseForm,
      qrCode,
      remainingTime,
      rowIcon,
      settingChip,
      workspace,
    }),
  )("%s sets each property in one place", async (_, recipe) => {
    expect(await recipeConflicts(recipe)).toEqual([]);
  });
});
