import { clipLink, clipName, openClipPanel, saved, typeInEditor } from "@copypaste/e2e/clip-page";
import { expect, test } from "@copypaste/e2e/test";

// A clip's setting carried across `lg`, as a tablet turns: from the sheet to the header's panel
// and back, with what was typed and focus, in a browser's own layout and focus.

const WIDE = { width: 1280, height: 860 };
const NARROW = { width: 800, height: 860 };

test("keeps a passphrase half typed as the screen crosses lg, both ways", async ({ page }) => {
  await page.setViewportSize(NARROW);
  await page.goto(clipLink(clipName()));
  await typeInEditor(page, "turned around");
  await expect(saved(page)).toBeVisible();

  await openClipPanel(page);
  const sheet = page.getByRole("dialog", { name: "Clip settings" });
  await sheet.getByRole("button", { name: /^Encryption/ }).click();
  await sheet.getByPlaceholder("Passphrase").fill("half typed");

  await page.setViewportSize(WIDE);
  const panelField = page
    .getByRole("dialog", { name: "Encryption" })
    .getByPlaceholder("Passphrase");
  await expect(panelField).toHaveValue("half typed");
  await expect(panelField).toBeFocused();
  // Still open once the sheet has gone for good.
  await page.waitForTimeout(500);
  await expect(panelField).toBeFocused();

  await page.setViewportSize(NARROW);
  const sheetField = sheet.getByPlaceholder("Passphrase");
  await expect(sheetField).toHaveValue("half typed");
  await expect(sheetField).toBeFocused();
});

test("keeps the expiry's choices open as the screen shrinks across lg", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await page.goto(clipLink(clipName()));
  await typeInEditor(page, "turned around");
  await expect(saved(page)).toBeVisible();

  await page.getByRole("button", { name: /^Expiry/ }).click();
  await page
    .getByRole("dialog", { name: "Expiry" })
    .getByRole("button", { name: "Change" })
    .click();

  await page.setViewportSize(NARROW);
  const done = page.getByRole("dialog", { name: "Clip settings" }).getByRole("button", {
    name: "Done",
  });
  await expect(done).toBeFocused();
  await expect(done).toHaveAttribute("aria-expanded", "true");
});
