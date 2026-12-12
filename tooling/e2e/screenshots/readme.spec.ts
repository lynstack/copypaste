import path from "node:path";
import { devices, type Browser, type Page } from "@playwright/test";
import { editor, expectDevices } from "../src/clip-page.ts";
import { sitePath } from "../src/servers.ts";
import { expect, test } from "../src/test.ts";

// The app's screenshots, each scene in both themes, written to docs/images as
// `<scene>-<theme>.png`. The root README shows `clip` in the reader's theme and links the rest.

const IMAGES = path.join(import.meta.dirname, "../../../docs/images");
const THEMES = ["light", "dark"] as const;
type Theme = (typeof THEMES)[number];

const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };
const PHONE = devices["Pixel 7"];

const CLIP_TEXT = `# Deploy checklist

- [x] Bump the version
- [x] Run the migrations on staging
- [ ] Rotate the API key

\`\`\`sh
pnpm release:version
\`\`\`
`;

/** A device of its own (its own storage and owner token) in `theme`, shaped as `device`. */
async function newDevice(browser: Browser, theme: Theme, device: object): Promise<Page> {
  const context = await browser.newContext({ ...device, colorScheme: theme });
  return context.newPage();
}

/** Creates a clip of `CLIP_TEXT` from the home page, under the memorable name it picks. */
async function createClip(page: Page) {
  await page.goto(sitePath("/"));
  await page.getByLabel("Text to share").fill(CLIP_TEXT);
  await page.getByRole("button", { name: "Create clip" }).click();
  await expect(editor(page)).toContainText("Rotate the API key");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
}

const shot = (page: Page, scene: string, theme: Theme) =>
  page.screenshot({ path: path.join(IMAGES, `${scene}-${theme}.png`), animations: "disabled" });

for (const theme of THEMES) {
  test(`home, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, DESKTOP);
    await page.goto(sitePath("/"));
    await expect(page.getByLabel("Text to share")).toBeVisible();
    await shot(page, "home", theme);
  });

  test(`a clip open on two devices, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, DESKTOP);
    await createClip(page);

    const other = await newDevice(browser, theme, PHONE);
    await other.goto(page.url());
    await expect(editor(other)).toContainText("Rotate the API key");
    await expectDevices(page, 2);
    // The other device adds a line, shown as typing for a few seconds after.
    await editor(other).getByText("pnpm release:version").click();
    await other.keyboard.press("End");
    await other.keyboard.insertText("\npnpm changeset publish");
    await expect(editor(page)).toContainText("changeset publish");
    await expect(page.getByText(/is typing/)).toBeVisible();
    await shot(page, "clip", theme);
  });

  test(`a clip on a phone, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, PHONE);
    await createClip(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shot(page, "phone", theme);
  });
}
