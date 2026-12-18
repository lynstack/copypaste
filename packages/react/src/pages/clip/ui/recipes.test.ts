import { recipeConflicts } from "@copypaste/ui/testing";
import { describe, expect, it } from "vitest";
import { checkWords } from "./check-for-changes";
import { fileColumn } from "./files/file-column";
import { fileName } from "./files/file-row";
import { fileTile, tileBadge } from "./files/file-tile";
import { settingChip } from "./header-settings";
import { textDock, workspace } from "./layout";
import { remainingTime } from "./panel/countdown";
import { passphraseForm } from "./panel/encryption-control";
import { expiryCard } from "./panel/expiry-card";
import { qrCode } from "./panel/share-menu";

describe("clip page recipes", () => {
  it.each(
    Object.entries({
      checkWords,
      expiryCard,
      fileColumn,
      fileName,
      fileTile,
      passphraseForm,
      qrCode,
      remainingTime,
      settingChip,
      textDock,
      tileBadge,
      workspace,
    }),
  )("%s sets each property in one place", async (_, recipe) => {
    expect(await recipeConflicts(recipe)).toEqual([]);
  });
});
