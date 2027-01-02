import { clipLink, clipName, editor, saved, typeInEditor } from "@copypaste/e2e/clip-page";
import { expect, test } from "@copypaste/e2e/test";
import type { Page } from "@playwright/test";

// Opening a clip by its name from another clip's page, which differ only in their fragment.

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

/** Opens `name` by the field the page's header offers at this width. */
async function openByName(page: Page, name: string, isMobile: boolean) {
  if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
  const field = page.getByRole("textbox", { name: "Open a clip by name" });
  await field.fill(name);
  await field.press("Enter");
}

test("shows the clip opened by name from another clip, and the first again on Back", async ({
  page,
  isMobile,
}) => {
  const first = clipName();
  const second = clipName();
  await page.goto(clipLink(second));
  await typeInEditor(page, "the second clip");
  await expect(saved(page)).toBeAttached();
  await page.goto(clipLink(first));
  // Left before it says it is saved: the save still goes to the clip it was typed in.
  await typeInEditor(page, "the first clip");
  await openByName(page, second, isMobile);

  await expect(heading(page)).toHaveText(`#${second}`);
  await expect(editor(page)).toHaveText("the second clip");
  await page.goBack();
  await expect(heading(page)).toHaveText(`#${first}`);
  await expect(editor(page)).toHaveText("the first clip");
  await page.reload();
  await expect(editor(page)).toHaveText("the first clip");
});

test("shows the clip opened by name from a clip's link that carries a query", async ({
  page,
  isMobile,
}) => {
  const second = clipName();
  await page.goto(clipLink(clipName()).replace("#", "?ref=x#"));
  await expect(editor(page)).toBeVisible();
  await openByName(page, second, isMobile);
  await expect(heading(page)).toHaveText(`#${second}`);
});
