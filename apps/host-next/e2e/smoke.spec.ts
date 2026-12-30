import { clipInLocation, LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import { API_PATHS } from "@copypaste/core/paths";
import {
  clipLink,
  clipName,
  editor,
  encryptClip,
  encryptedShown,
  expectDevices,
  expiryShown,
  getClipApi,
  isClipApiCall,
  namesClipOutsideApi,
  openExpiry,
  openPanelRow,
  otherDevice,
  saved,
  typeAt,
  typeInEditor,
} from "@copypaste/e2e/clip-page";
import { sitePath } from "@copypaste/e2e/servers";
import { expect, test } from "@copypaste/e2e/test";
import { THEME_COLORS } from "@copypaste/next/testing";
import { REMEMBERED_KEY_DAYS } from "@copypaste/react/shared/config";
import { KEY_STORE } from "@copypaste/react/shared/crypto";
import { type Page, type Request } from "@playwright/test";
import { REALTIME_SOCKET } from "./realtime-socket";

// The main paths through the deployed app, end to end: the browser, the API, the database and
// live sync. Each test uses its own clip name.

test("creates a clip from the home page that keeps its text across a reload", async ({ page }) => {
  await page.goto(sitePath("/"));
  await page.getByLabel("Text to share").fill("hello from the home page");
  await page.getByRole("button", { name: "Create clip" }).click();

  await expect(editor(page)).toHaveText("hello from the home page");
  await page.reload();
  await expect(editor(page)).toHaveText("hello from the home page");
});

test("creates another clip after going back to the home page", async ({ page }) => {
  await page.goto(sitePath("/"));
  await page.getByLabel("Text to share").fill("first clip");
  await page.getByRole("button", { name: "Create clip" }).click();
  await expect(editor(page)).toHaveText("first clip");

  // The home page is kept, not remounted, so it must have reset itself.
  await page.goBack();
  await expect(page.getByLabel("Text to share")).toHaveValue("");
  await page.getByLabel("Text to share").fill("second clip");
  await page.getByRole("button", { name: "Create clip" }).click();
  await expect(editor(page)).toHaveText("second clip");
});

test("opens a deleted clip's name afresh from the home page", async ({ page }) => {
  const name = clipName();
  await page.goto(clipLink(name));
  await typeInEditor(page, "to delete");
  await expect(saved(page)).toBeVisible();
  await openPanelRow(page, "More");
  await page.getByRole("button", { name: /^Delete clip\s*For everyone/ }).click();
  await page.getByRole("button", { name: "Delete clip", exact: true }).click();
  await expect(page.getByText("You deleted this clip.")).toBeVisible();

  // Next.js keeps the clip page, and shows it again for the same name.
  await page.getByRole("link", { name: "Create a new clip" }).click();
  await page.getByRole("textbox", { name: "Have a clip name?" }).fill(name);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`#${name}`);
  await typeInEditor(page, "made again");
  await expect(saved(page)).toBeVisible();
});

test("opens no clip at a typed /<name>, which isn't a page", async ({ page }) => {
  const name = clipName();
  const response = await page.goto(sitePath(`/${name}`));
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page doesn't exist");
  await expect(page.getByText("/clip#my-clip")).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
});

test("names the clip in no request's path, nor in Next.js's headers", async ({ page }) => {
  const name = clipName();
  const checks: Promise<string | null>[] = [];
  const check = (request: Request) => {
    checks.push(namesClipOutsideApi(request, name).then((names) => (names ? request.url() : null)));
  };
  page.on("request", check);
  await page.goto(clipLink(name));
  await typeInEditor(page, "out of the logs");
  await expect(saved(page)).toBeVisible();
  await page.getByRole("link", { name: "New clip" }).click();
  await expect(page.getByLabel("Text to share")).toBeVisible();
  await page.goBack();
  await expect(editor(page)).toHaveText("out of the logs");
  // Stop first: a request the page sends as the test ends can't be read.
  page.off("request", check);
  expect((await Promise.all(checks)).filter((url) => url !== null)).toEqual([]);
});

test("follows Back and Forward between two clips' links", async ({ page }) => {
  const [first, second] = [clipName(), clipName()];
  const shows = async (name: string, text: string) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`#${name}`);
    await expect(editor(page)).toHaveText(text);
  };
  await page.goto(clipLink(first));
  await typeInEditor(page, "first clip");
  await expect(saved(page)).toBeVisible();
  // Only the fragment differs: the page moves within itself.
  await page.goto(clipLink(second));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`#${second}`);
  await typeInEditor(page, "second clip");
  await expect(saved(page)).toBeVisible();

  await page.goBack();
  await shows(first, "first clip");
  await page.goForward();
  await shows(second, "second clip");
});

test("syncs text between two devices, encrypted end to end", async ({ page, browser }) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "first words");
  await expect(saved(page)).toBeAttached();

  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("first words");
  await expectDevices(page, 2);

  await typeInEditor(page, "typed on the first device");
  await expect(editor(other)).toHaveText("typed on the first device");

  await encryptClip(page, "correct horse");

  await expect(other.getByText("This clip is encrypted")).toBeVisible();
  await other.getByRole("textbox", { name: "Passphrase" }).fill("correct horse");
  await other.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(other)).toHaveText("typed on the first device");

  await typeInEditor(other, "secret reply");
  await expect(editor(page)).toHaveText("secret reply");
});

test("shares a clip by a secret link, whose key no request carries", async ({ page, browser }) => {
  const name = clipName();
  // Every request either device makes: its URL, headers and body.
  const recorded: Promise<string>[] = [];
  const record = (req: Request) => {
    recorded.push(
      req.allHeaders().then((all) => `${req.url()} ${JSON.stringify(all)} ${req.postData() ?? ""}`),
    );
  };
  page.context().on("request", record);
  await page.goto(clipLink(name));
  await typeInEditor(page, "words for one link");
  await expect(saved(page)).toBeAttached();

  await openPanelRow(page, "Encryption");
  // Its card's Turn on, then its confirm's.
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(encryptedShown(page)).toBeVisible();
  await expect.poll(() => linkSecretIn(page.url(), name)).toMatch(LINK_SECRET_PATTERN);
  const link = page.url();
  // Matched just above: never the empty string, which every line would include.
  const secret = linkSecretIn(link, name) ?? "";
  const stored = (await (await getClipApi(page.request, name)).json()) as { clip: object };
  // Locked to a request proving none of its key, opened by a link's slot alone, whose secret it
  // keeps only sealed.
  expect(stored.clip).toMatchObject({
    locked: true,
    keySlots: [expect.objectContaining({ kind: "link", kdfIterations: null })],
  });
  expect(JSON.stringify(stored)).not.toContain("words for one link");

  const reader = await browser.newContext();
  reader.on("request", record);
  const other = await reader.newPage();
  await other.goto(link);
  await expect(editor(other)).toHaveText("words for one link");
  const withoutKey = await reader.newPage();
  await withoutKey.goto(clipLink(name));
  await expect(withoutKey.getByText("This clip opens only with its full link")).toBeVisible();
  await expect(withoutKey.getByRole("textbox", { name: "Passphrase" })).toHaveCount(0);
  // Every request made so far, its headers read: none is left to read once the contexts close.
  page.context().off("request", record);
  reader.off("request", record);
  const sent = await Promise.all(recorded);
  // What was recorded holds the clip's loads and saves, which a key would have gone with.
  expect(sent.some((line) => line.includes(API_PATHS.clip))).toBe(true);
  expect(sent.filter((line) => line.includes(secret))).toEqual([]);
});

/** The secret the link `url` carries for the clip `name` (`clipInLocation`); null: none. */
/**
 * Picks `language`, named in itself: from the header's language menu from `sm`, from the menu's
 * sheet below it, which it closes again.
 */
async function switchLanguage(page: Page, language: string) {
  if ((page.viewportSize()?.width ?? 0) >= 640) {
    await page.getByRole("button", { name: /· (Language|Ngôn ngữ): / }).click();
    await page.getByRole("menuitemradio", { name: language }).click();
    return;
  }
  await page.getByRole("button", { name: /^(Menu|Tuỳ chọn)$/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText(language, { exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
}

function linkSecretIn(url: string, name: string): string | null {
  const { pathname, hash } = new URL(url);
  const shown = clipInLocation(pathname, hash);
  return shown.form === "link" && shown.name === name ? shown.secret : null;
}

/** How many keys the page's browser keeps (`@copypaste/react`'s `shared/crypto/key-store.ts`). */
async function keptKeyCount({ db, store }: typeof KEY_STORE): Promise<number> {
  // Opening a database that doesn't exist would create it without the store the app needs.
  const databases = await indexedDB.databases();
  if (!databases.some(({ name }) => name === db)) return 0;
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(db);
    open.onerror = () => reject(open.error ?? new Error("IndexedDB unavailable"));
    open.onsuccess = () => {
      const count = open.result.transaction(store).objectStore(store).count();
      count.onsuccess = () => resolve(count.result);
    };
  });
}

/** Waits until the page's browser keeps `count` keys: the page goes on before IndexedDB commits. */
const expectKeptKeys = (page: Page, count: number) =>
  expect.poll(() => page.evaluate(keptKeyCount, KEY_STORE)).toBe(count);

test("opens an encrypted clip after a reload when this device remembers its key", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "remembered words");
  await expect(saved(page)).toBeAttached();
  await encryptClip(page, "correct horse");

  const other = await otherDevice(browser, url);
  const rememberRow = other.locator("label").filter({ hasText: "Remember on this device" });
  const remember = other.getByRole("switch", { name: "Remember on this device" });
  // A person taps the switch's row, its label; the input itself is visually hidden.
  await rememberRow.click();
  await expect(remember).toBeChecked();
  await other.getByRole("textbox", { name: "Passphrase" }).fill("correct horse");
  await other.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(other)).toHaveText("remembered words");

  await expectKeptKeys(other, 1);
  await other.reload();
  await expect(editor(other)).toHaveText("remembered words");

  await openPanelRow(other, "Encryption");
  await expect(remember).toBeChecked();
  await rememberRow.click();
  await expect(remember).not.toBeChecked();
  await expectKeptKeys(other, 0);
  await other.reload();
  await expect(other.getByRole("textbox", { name: "Passphrase" })).toBeVisible();
});

test("asks for the passphrase again once a remembered key ran out", async ({ page, browser }) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "words kept a week");
  await expect(saved(page)).toBeAttached();
  await encryptClip(page, "correct horse");

  const other = await otherDevice(browser, url);
  await other.locator("label").filter({ hasText: "Remember on this device" }).click();
  await other.getByRole("textbox", { name: "Passphrase" }).fill("correct horse");
  await other.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(other)).toHaveText("words kept a week");

  await expectKeptKeys(other, 1);
  await other.clock.install({ time: Date.now() + (REMEMBERED_KEY_DAYS * 24 + 1) * 3_600_000 });
  await other.reload();
  await expect(other.getByRole("textbox", { name: "Passphrase" })).toBeVisible();
});

test("merges what two devices type at once, keeping both", async ({ page, browser }) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "hello");
  await expect(saved(page)).toBeAttached();
  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("hello");

  await Promise.all([
    typeAt(page, "ControlOrMeta+Home", "A: "),
    typeAt(other, "ControlOrMeta+End", " :B"),
  ]);

  await expect(editor(page)).toHaveText("A: hello :B");
  await expect(editor(other)).toHaveText("A: hello :B");
  await expect(saved(page)).toBeAttached();
  await expect(saved(other)).toBeAttached();
  await page.reload();
  await expect(editor(page)).toHaveText("A: hello :B");
});

test("shows where another device's caret and selection are, under its name", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "hello world");
  await expect(saved(page)).toBeAttached();
  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("hello world");

  await typeAt(page, "ControlOrMeta+End", "!");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(other.locator(".cm-peer-selection")).toHaveText("!");
  await expect(other.locator(".cm-peer-caret")).toHaveCount(1);
  await expect(editor(other)).toHaveText("hello world!");

  await page.getByRole("heading", { level: 1 }).click();
  await expect(other.locator(".cm-peer-caret")).toHaveCount(0);
});

test("merges two devices' typing, deleting and undoing in an encrypted clip", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "hello world");
  await expect(saved(page)).toBeAttached();
  await encryptClip(page, "correct horse");
  const other = await otherDevice(browser, url);
  await other.getByRole("textbox", { name: "Passphrase" }).fill("correct horse");
  await other.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(other)).toHaveText("hello world");

  await Promise.all([
    typeAt(page, "ControlOrMeta+Home", "A: "),
    typeAt(other, "ControlOrMeta+End", " :B"),
  ]);
  await expect(editor(page)).toHaveText("A: hello world :B");
  await expect(editor(other)).toHaveText("A: hello world :B");

  // A deletion inserts nothing, and is saved all the same.
  for (let i = 0; i < 3; i++) await other.keyboard.press("Backspace");
  await expect(editor(page)).toHaveText("A: hello world");
  // Undo takes back only this device's text.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor(page)).toHaveText("hello world");
  await expect(editor(other)).toHaveText("hello world");

  await expect(saved(page)).toBeAttached();
  await expect(saved(other)).toBeAttached();
  await page.reload();
  await page.getByRole("textbox", { name: "Passphrase" }).fill("correct horse");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(page)).toHaveText("hello world");
});

test("merges what a device typed offline once it is back online", async ({ page, browser }) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "hello");
  await expect(saved(page)).toBeAttached();
  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("hello");

  await other.context().setOffline(true);
  await typeAt(other, "ControlOrMeta+End", " :offline");
  await typeAt(page, "ControlOrMeta+Home", "online: ");
  await expect(saved(page)).toBeAttached();
  await expect(editor(other)).toHaveText("hello :offline");

  await other.context().setOffline(false);
  await expect(editor(other)).toHaveText("online: hello :offline");
  await expect(editor(page)).toHaveText("online: hello :offline");
  await expect(saved(other)).toBeAttached();
  await page.reload();
  await expect(editor(page)).toHaveText("online: hello :offline");
});

test("catches up soon after a frozen tab's connection died unnoticed", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "first words");
  await expect(saved(page)).toBeAttached();

  // The other device's connection goes through a proxy that can stop it without a close.
  const context = await browser.newContext();
  const stops: (() => void)[] = [];
  await context.routeWebSocket(REALTIME_SOCKET, (ws) => {
    const server = ws.connectToServer();
    let open = true;
    ws.onMessage((m) => open && server.send(m));
    server.onMessage((m) => open && ws.send(m));
    stops.push(() => (open = false));
  });
  const other = await context.newPage();
  await other.goto(url);
  await expect(editor(other)).toHaveText("first words");
  await expectDevices(page, 2);

  const lifecycle = await context.newCDPSession(other);
  await lifecycle.send("Page.setWebLifecycleState", { state: "frozen" });
  for (const stop of stops.splice(0)) stop();
  await typeInEditor(page, "changed while the other tab slept");
  await expect(saved(page)).toBeAttached();
  await lifecycle.send("Page.setWebLifecycleState", { state: "active" });
  // Waking by CDP fires no lifecycle event; coming back to a hidden tab fires this one.
  await other.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  // Realtime alone would notice only after its heartbeats time out, 25-50 s later.
  await expect(editor(other)).toHaveText("changed while the other tab slept", { timeout: 15_000 });
  await typeInEditor(page, "typed after it woke");
  await expect(editor(other)).toHaveText("typed after it woke");
});

test("draws a code block as a box, its fences shown only while the caret is in it", async ({
  page,
}) => {
  await page.goto(clipLink(clipName()));
  await typeInEditor(page, "intro\n```\nfirst\nlast\n```\nafter");
  // The fence lines stay as the box's edges, their backticks hidden while the caret is outside.
  const block = page.locator(".cm-md-block");
  await expect(block).toHaveCount(4);
  await expect(editor(page)).not.toContainText("```");

  // Lines below a block take clicks where they are drawn.
  await page.locator(".cm-line", { hasText: /^after$/ }).click({ position: { x: 1, y: 8 } });
  await page.keyboard.type("!");
  await expect(page.locator(".cm-line", { hasText: /^!after$/ })).toBeVisible();

  // End on the code's last line stays in the code, where the caret shows the block's fences.
  await block.filter({ hasText: /^last$/ }).click({ position: { x: 20, y: 4 } });
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect(block.filter({ hasText: /^last!$/ })).toBeVisible();
  await expect(block.filter({ hasText: /^```$/ })).toHaveCount(2);
});

test("lets one reader reveal a burn-after-read clip, and no one after", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await openPanelRow(page, "Burn after read");
  // A person taps the switch's row, its label; the input itself is visually hidden.
  await page
    .locator("label")
    .filter({ hasText: /burn after read/i })
    .click();
  await expect(page.getByRole("switch", { name: /burn after read/i })).toBeChecked();
  await page.keyboard.press("Escape");
  await typeInEditor(page, "read me once");
  await expect(saved(page)).toBeAttached();

  const reader = await otherDevice(browser, url);
  await expect(reader.getByText("This clip will self-destruct")).toBeVisible();
  await reader.getByRole("button", { name: "Reveal clip" }).click();
  await expect(editor(reader)).toHaveText("read me once");

  const late = await otherDevice(browser, url);
  await expect(late.getByText(/not saved yet/i)).toBeVisible();
});

test("loads an unchanged clip again as a 304, with no body, and the whole clip once it changed", async ({
  page,
  browser,
}) => {
  const name = clipName();
  await page.goto(clipLink(name));
  await typeInEditor(page, "unchanged");
  await expect(saved(page)).toBeAttached();

  const reader = await (await browser.newContext()).newPage();
  const loads: number[] = [];
  reader.on("response", (res) => {
    if (isClipApiCall(res.request(), "GET", name)) loads.push(res.status());
  });
  await reader.goto(clipLink(name));
  await expect(editor(reader)).toHaveText("unchanged");
  // The first load, then the catch-up on joining the channel, which finds nothing new.
  await expect.poll(() => loads).toEqual([200, 304]);

  await typeAt(page, "ControlOrMeta+End", ", then changed");
  await expect(editor(reader)).toHaveText("unchanged, then changed");
  await reader.reload();
  await expect(editor(reader)).toHaveText("unchanged, then changed");
});

test("changes the expiry on one device, which another shows, and keeps saving after", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "expiring");
  await expect(saved(page)).toBeAttached();
  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("expiring");

  await openExpiry(page);
  const before = await expiryShown(page);
  await page.getByRole("button", { name: "+1d" }).click();
  await expect.poll(() => expiryShown(page)).not.toBe(before);
  const extended = await expiryShown(page);
  await openExpiry(other);
  await expect.poll(() => expiryShown(other)).toBe(extended);

  await page.getByRole("button", { name: "Change" }).click();
  await page.getByRole("button", { name: "Keep while in use" }).click();
  await expect(other.getByText("Kept while in use").first()).toBeVisible();
  // A phone's sheet is modal, and the expiry's popover covers the text: both close first.
  await other.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await typeAt(page, "ControlOrMeta+End", ", still saved");
  await expect(editor(other)).toHaveText("expiring, still saved");
  await other.reload();
  await expect(editor(other)).toHaveText("expiring, still saved");
  await openExpiry(other);
  await expect(other.getByText("Kept while in use").first()).toBeVisible();
});

test("shares the clip with its QR code, in a panel a tap outside closes", async ({ page }) => {
  await page.goto(clipLink(clipName()));
  // In the header from `lg`, in the bar along the bottom below it: one set shows.
  await expect(page.getByRole("button", { name: "Copy link" })).toHaveCount(1);
  // From `lg` the menu beside Copy link has the QR code on a page; below it, Share's menu has it.
  const wide = (page.viewportSize()?.width ?? 0) >= 1024;
  if (wide) {
    await page.getByRole("button", { name: "More ways to share" }).click();
    await page.getByRole("button", { name: /^Scan to open on another device/ }).click();
  } else await page.getByRole("button", { name: "Share", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Share this clip" });
  await expect(panel.getByRole("img", { name: "QR code for this clip" })).toBeVisible();
  if (!wide) await expect(panel.getByRole("button", { name: "Copy link" })).toBeInViewport();

  await page.mouse.click(5, 5);
  await expect(panel).toBeHidden();
});

test("serves the reader's language, and switches it without losing an unlocked clip", async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: "vi-VN" });
  const page = await context.newPage();
  // The HTML itself is Vietnamese: nothing shows in English first.
  const html = (await (await page.goto(sitePath("/")))?.text()) ?? "";
  expect(html).toContain('<html lang="vi"');
  expect(html).toContain("Clipboard online: dán ở đây, mở ở bất kỳ đâu");

  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "chữ bí mật", "Nội dung clip");
  await openPanelRow(page, "Mã hoá", "Cài đặt clip");
  await page.getByRole("textbox", { name: "Mật khẩu" }).fill("correct horse");
  await page.getByRole("button", { name: "Mã hoá", exact: true }).click();
  await expect(encryptedShown(page, "Đã mã hoá", { name: "Mã hoá", off: "Tắt" })).toBeVisible();
  await page.keyboard.press("Escape");

  // The key lives in memory: switching must not reload the page.
  await switchLanguage(page, "English");
  await expect(encryptedShown(page)).toBeVisible();
  await expect(editor(page)).toHaveText("chữ bí mật");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  // Pages the router fetched before the switch follow the choice too.
  await page.getByRole("link", { name: "New clip" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Online clipboard: paste here, open anywhere",
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await switchLanguage(page, "Tiếng Việt");
  const viEditor = page.getByRole("textbox", { name: "Nội dung clip" });
  // A page fetched after the switch mounts the app afresh in the picked language.
  await page.getByLabel("Văn bản cần chia sẻ").fill("clip khác");
  await page.getByRole("button", { name: "Tạo clip" }).click();
  await expect(viEditor).toHaveText("clip khác");
  await page.goBack();
  await page.goBack();
  // Back on the first clip in the picked language, still unlocked: the tab holds its key.
  await expect(encryptedShown(page, "Đã mã hoá", { name: "Mã hoá", off: "Tắt" })).toBeVisible();
  await expect(viEditor).toHaveText("chữ bí mật");
  await expect(page.getByText("Clip này đã được mã hoá", { exact: true })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");

  // The choice outlasts the page, and wins over the browser's language.
  await switchLanguage(page, "English");
  await page.goto(sitePath("/"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Online clipboard: paste here, open anywhere",
  );
  await context.close();
});

test("serves each page in the language its request asks for", async ({ request }) => {
  const langOf = async (path: string, headers: Record<string, string> = {}) => {
    const html = await (await request.get(sitePath(path), { headers })).text();
    return /<html lang="(\w+)"/.exec(html)?.[1];
  };
  expect(await langOf("/")).toBe("en");
  expect(await langOf("/", { "accept-language": "vi-VN,vi;q=0.9" })).toBe("vi");
  expect(await langOf("/", { "accept-language": "en-US,vi;q=0.9" })).toBe("en");
  // A choice beats the browser's language, and a link that names one beats both.
  expect(await langOf("/", { cookie: "lang=en", "accept-language": "vi" })).toBe("en");
  expect(await langOf("/?lang=vi", { cookie: "lang=en" })).toBe("vi");
  // The clip page, the same for every clip, follows the same rules.
  expect(await langOf("/clip")).toBe("en");
  expect(await langOf("/clip", { "accept-language": "vi" })).toBe("vi");
  const home = await (await request.get(sitePath("/?lang=vi"))).text();
  // React writes the attribute as hrefLang; HTML attribute names ignore case.
  expect(home).toMatch(/hreflang="vi"/i);
  const canonical = sitePath("/?lang=vi").replace(/[/?]/g, "\\$&");
  expect(home).toMatch(new RegExp(`rel="canonical" href="[^"]*${canonical}"`));
});

test("shows a kept dark theme before the app's scripts run, and keeps its browser bar color across a navigation", async ({
  browser,
}) => {
  const context = await browser.newContext({ colorScheme: "light" });
  // Written out, as browsers already have it stored: renaming the key must keep reading this one.
  await context.addInitScript(() => localStorage.setItem("copypaste:theme", "dark"));
  const page = await context.newPage();
  /** The color the browser bar takes: the first theme-color meta whose media matches. */
  const barColor = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].find(
          (meta) => !meta.media || matchMedia(meta.media).matches,
        )?.content,
    );
  const isDark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));

  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.goto(clipLink(clipName()));
  expect(await isDark()).toBe(true);
  expect(await barColor()).toBe(THEME_COLORS.dark);

  await page.unroute("**/_next/static/**/*.js");
  await page.reload();
  const clipTitle = await page.title();
  await page.getByRole("link", { name: "New clip" }).click();
  await expect(page.getByLabel("Text to share")).toBeVisible();
  // The new page's metadata has reached <head> too, and left the bar color as the theme set it.
  await expect(page).not.toHaveTitle(clipTitle);
  expect(await isDark()).toBe(true);
  expect(await barColor()).toBe(THEME_COLORS.dark);
  await context.close();
});
