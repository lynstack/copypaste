import path from "node:path";
import { devices, type Browser, type Page } from "@playwright/test";
import {
  editor,
  encryptClip,
  expectDevices,
  openClipPanel,
  openPanelRow,
  pickFile,
} from "../src/clip-page.ts";
import { sitePath } from "../src/servers.ts";
import { expect, test } from "../src/test.ts";

// The app's screenshots, each scene in both themes, written to docs/images as
// `<scene>-<theme>.png`. The root README shows `clip` in the reader's theme and links the rest.

const IMAGES = path.join(import.meta.dirname, "../../../docs/images");
const THEMES = ["light", "dark"] as const;
type Theme = (typeof THEMES)[number];

const DESKTOP = { viewport: { width: 1280, height: 880 }, deviceScaleFactor: 2 };
const PHONE = devices["Pixel 7"];
/** A screen that shows one card at its center, cropped to it so it doesn't float in space. */
const CARD = { viewport: { width: 1280, height: 600 }, deviceScaleFactor: 2 };

const CLIP_TEXT = `# Release handoff

Ship **v0.3** _today_ at 17:00, notes in [the plan](https://example.com/plan).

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

/** Creates a clip of `text` from the home page, under the memorable name it picks. */
async function createClip(page: Page, text = CLIP_TEXT) {
  await page.goto(sitePath("/"));
  await page.getByLabel("Text to share").fill(text);
  await page.getByRole("button", { name: "Create clip" }).click();
  await expect(editor(page)).toContainText(text.split("\n")[0]?.replace(/^# /, "") ?? "");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
}

/** A chart drawn in `theme`, as a PNG a person would paste as a screenshot. */
async function chartImage(browser: Browser, theme: Theme): Promise<Buffer> {
  const page = await newDevice(browser, theme, {
    viewport: { width: 640, height: 360 },
    deviceScaleFactor: 1,
  });
  const ink = theme === "dark" ? "#e4e4e7" : "#18181b";
  const paper = theme === "dark" ? "#18181b" : "#ffffff";
  const bars = [38, 52, 47, 66, 74, 69, 88]
    .map(
      (h, i) =>
        `<rect x="${60 + i * 76}" y="${300 - h * 3}" width="48" height="${h * 3}" rx="6" fill="#6d5dfc" opacity="${0.55 + i * 0.06}"/>`,
    )
    .join("");
  await page.setContent(
    `<body style="margin:0;background:${paper};font-family:system-ui">
      <svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
        <text x="40" y="44" fill="${ink}" font-size="20" font-weight="600">Requests per day</text>
        <line x1="40" y1="300" x2="600" y2="300" stroke="${ink}" opacity="0.2"/>
        ${bars}
      </svg></body>`,
  );
  const png = await page.screenshot();
  await page.context().close();
  return png;
}

/**
 * Sends `file` from `sender` straight to `receiver`, the only other device on the clip, as two
 * people do: the invite, the code each compares, the file saved on the receiver.
 */
async function sendDirectly(
  sender: Page,
  receiver: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  await pickFile(sender, "Send directly", file);
  const picker = sender.getByRole("dialog");
  await expect(picker.getByRole("radio")).toBeChecked();
  await picker.getByRole("button", { name: "Send invite" }).click();
  await receiver.getByRole("dialog").getByRole("button", { name: "Take it" }).click();
  const code = receiver.getByRole("dialog").locator(".font-mono");
  await expect(code).toHaveText(/^\d{3} \d{3}$/);
  const shown = await code.innerText();
  await receiver.getByRole("button", { name: "Same" }).click();
  const saved = receiver.waitForEvent("download");
  await sender.getByRole("dialog").getByRole("button", { name: shown }).click();
  await saved;
  await expect(sender.getByText(/^Sent to/)).toBeVisible();
}

const shot = (page: Page, scene: string, theme: Theme) =>
  page.screenshot({ path: path.join(IMAGES, `${scene}-${theme}.png`), animations: "disabled" });

for (const theme of THEMES) {
  test(`home, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, DESKTOP);
    await page.goto(sitePath("/"));
    // Shown once the site's settings load; until then, the page holds placeholders.
    await expect(page.getByText("Paste or drop files to attach them")).toBeVisible();
    await shot(page, "home", theme);
  });

  test(`a clip open on two devices, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, DESKTOP);
    await createClip(page);
    await pickFile(page, "Attach files", {
      name: "requests.png",
      mimeType: "image/png",
      buffer: await chartImage(browser, theme),
    });
    await pickFile(page, "Attach files", {
      name: "release-notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# v0.3\n\n- Faster saves\n"),
    });

    const other = await newDevice(browser, theme, PHONE);
    await other.goto(page.url());
    await expect(editor(other)).toContainText("Rotate the API key");
    await expectDevices(page, 2);
    await sendDirectly(page, other, {
      name: "release-demo.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.alloc(4 * 1024 * 1024, 7),
    });
    await sendDirectly(other, page, {
      name: "IMG_2041.HEIC",
      mimeType: "image/heic",
      buffer: Buffer.alloc(3 * 1024 * 1024, 9),
    });
    // The other device adds a line, shown as typing for a few seconds after.
    await editor(other).getByText("pnpm release:version").click();
    await other.keyboard.press("End");
    await other.keyboard.insertText("\npnpm changeset publish");
    await expect(editor(page)).toContainText("changeset publish");
    await expect(page.getByText(/is typing/)).toBeVisible();
    await shot(page, "clip", theme);
  });

  test(`sharing a clip, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, DESKTOP);
    await createClip(page);
    await page.getByRole("button", { name: /^More ways to share/ }).click();
    await page.getByRole("button", { name: /^Scan to open/ }).click();
    await expect(page.getByRole("img", { name: "QR code for this clip" })).toBeVisible();
    await shot(page, "share", theme);
  });

  test(`a burn-after-read clip, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, DESKTOP);
    await createClip(page, "# Wi-Fi password\n\n`correct-horse-battery-staple`\n");
    await openPanelRow(page, "Burn after read");
    await page
      .locator("label")
      .filter({ hasText: /burn after read/i })
      .click();
    await page.keyboard.press("Escape");
    const reader = await newDevice(browser, theme, CARD);
    await reader.goto(page.url());
    await expect(reader.getByText("This clip will self-destruct")).toBeVisible();
    await shot(reader, "sealed", theme);
  });

  test(`an encrypted clip on another device, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, DESKTOP);
    await createClip(page);
    await encryptClip(page, "correct horse battery staple");
    const reader = await newDevice(browser, theme, CARD);
    await reader.goto(page.url());
    await expect(reader.getByRole("textbox", { name: "Passphrase" })).toBeVisible();
    await shot(reader, "locked", theme);
  });

  test(`a clip's settings on a phone, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, PHONE);
    await createClip(page);
    await openClipPanel(page);
    await expect(page.getByRole("dialog", { name: "Clip settings" })).toBeVisible();
    await shot(page, "phone-settings", theme);
  });

  test(`a clip on a phone, ${theme}`, async ({ browser }) => {
    const page = await newDevice(browser, theme, PHONE);
    await createClip(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shot(page, "phone", theme);
  });
}
