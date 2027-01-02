import { clipLink, clipName, editor } from "@copypaste/e2e/clip-page";
import { sitePath } from "@copypaste/e2e/servers";
import { expect, test } from "@copypaste/e2e/test";
import type { Page } from "@playwright/test";

// What a person does on a page the server rendered before its scripts run, as on a slow connection.

/** Holds the scripts of each page opened next, until the function it returns lets them through. */
async function holdScripts(page: Page) {
  const held = Promise.withResolvers<void>();
  await page.route("**/_next/static/**/*.js", async (route) => {
    await held.promise;
    await route.continue();
  });
  return held.resolve;
}

/** Shown once the home page's form runs: only its script knows the site's limits. */
const formRuns = (page: Page) => page.getByText("Paste or drop files to attach them");

test("keeps the text typed before the home page's scripts run, and creates the clip with it", async ({
  page,
}) => {
  const runScripts = await holdScripts(page);
  await page.goto(sitePath("/"), { waitUntil: "commit" });
  const field = page.getByLabel("Text to share");
  await field.fill("typed early");
  const create = page.getByRole("button", { name: "Create clip" });
  await create.click();

  runScripts();
  await expect(formRuns(page)).toBeVisible();
  await expect(field).toHaveValue("typed early");
  await create.click();
  await expect(editor(page)).toHaveText("typed early");
});

test("keeps a clip's name typed before the home page's scripts run, and opens it", async ({
  page,
}) => {
  const name = clipName();
  const runScripts = await holdScripts(page);
  await page.goto(sitePath("/"), { waitUntil: "commit" });
  await page.getByRole("textbox", { name: "Have a clip name?" }).fill(name);

  runScripts();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`#${name}`);
});

test("keeps a name typed in a clip's header before its scripts run, though Enter was pressed", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "a phone's header has no field");
  const name = clipName();
  const other = clipName();
  const runScripts = await holdScripts(page);
  await page.goto(clipLink(name), { waitUntil: "commit" });
  const field = page.getByRole("textbox", { name: "Open a clip by name" });
  await field.fill(other);
  await field.press("Enter");

  runScripts();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`#${name}`);
  await expect(editor(page)).toBeVisible();
  await expect(field).toHaveValue(other);
});

test("leaves the form empty on Back, which brings back no encryption chosen for its text", async ({
  page,
}) => {
  await page.goto(sitePath("/"));
  await expect(formRuns(page)).toBeVisible();
  await page.getByLabel("Text to share").fill("meant to be encrypted");
  // The browser asks before a page holding text is left.
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(clipLink(clipName()));
  await page.goBack();
  await expect(formRuns(page)).toBeVisible();
  await expect(page.getByLabel("Text to share")).toHaveValue("");
});
