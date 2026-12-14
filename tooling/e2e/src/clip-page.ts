// Its helpers run code in the page too (`page.evaluate`).
/// <reference lib="dom" />
import { readFile } from "node:fs/promises";
import { clipAddressPath } from "@copypaste/core/clip-link";
import { API_PATHS } from "@copypaste/core/paths";
import { CLIP_KEY_PROOF_HEADER, CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
  type Request,
} from "@playwright/test";
import { sitePath } from "./servers.ts";

// What the end-to-end tests do on a clip's page, shared by every spec.

export const clipName = () => `smoke-${crypto.randomUUID().slice(0, 13)}`;

/** The link to the clip `name` on the site under test, as the app makes it: `/clip#name`. */
export const clipLink = (name: string) => sitePath(clipAddressPath(name));

/**
 * GETs the API's route about the clip `name`, as the page asks it: at `route` (`""` the clip's
 * own, else one of `CLIP_SUBROUTES`) below `API_PATHS.clip`, the name in its header, proving the
 * clip's key with `keyProof` when given (`keyProofOf`).
 */
export const getClipApi = (
  request: APIRequestContext,
  name: string,
  route = "",
  keyProof: string | null = null,
) =>
  request.get(sitePath(`${API_PATHS.clip}${route}`), {
    headers: {
      [CLIP_NAME_HEADER]: encodeURIComponent(name),
      ...(keyProof === null ? {} : { [CLIP_KEY_PROOF_HEADER]: keyProof }),
    },
  });

/** The proof of a clip's key the page's call `req` sent; null: none. */
export const keyProofOf = (req: Request): string | null =>
  req.headers()[CLIP_KEY_PROOF_HEADER] ?? null;

/** Whether `req` is the page's `method` call about the clip `name` at `route`, as `getClipApi`. */
export const isClipApiCall = (req: Request, method: string, name: string, route = "") =>
  req.method() === method &&
  new URL(req.url()).pathname === sitePath(`${API_PATHS.clip}${route}`) &&
  req.headers()[CLIP_NAME_HEADER] === encodeURIComponent(name);
/**
 * Whether `req` names the clip `name` anywhere but the API's own header (`CLIP_NAME_HEADER`),
 * which access logs don't keep: its URL, or any other header the browser sent.
 */
export async function namesClipOutsideApi(req: Request, name: string): Promise<boolean> {
  const { [CLIP_NAME_HEADER]: _named, ...others } = await req.allHeaders();
  return req.url().includes(name) || Object.values(others).some((value) => value.includes(name));
}
export const editor = (page: Page) => page.getByRole("textbox", { name: "Clip content" });

/**
 * Replaces the editor's text by selecting all with the keyboard and typing. Not `fill`: it
 * selects through the DOM and types in the same instant, and CodeMirror reads a DOM selection
 * a moment late on Android, so text arriving from another device in between redraws the line
 * and the typed text is inserted beside the old text instead of over it. No text is lost either
 * way.
 */
export async function typeInEditor(page: Page, text: string, name = "Clip content") {
  await page.getByRole("textbox", { name }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}
/** Types `text` after moving the caret with `key` (e.g. "ControlOrMeta+End"). */
export async function typeAt(page: Page, key: string, text: string) {
  await editor(page).click();
  await page.keyboard.press(key);
  await page.keyboard.insertText(text);
}

/**
 * That the clip shows as encrypted: from `lg` its header button saying how it opens (named
 * `button` and then something other than `off`), on phones its mark `name` by the clip's name,
 * found too while the settings' sheet over the page hides it from the accessibility tree.
 */
/** `text` as a regular expression matches it, its special characters taken as they are. */
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const encryptedShown = (
  page: Page,
  name = "Encrypted",
  button: { name: string; off: string } = { name: "Encryption", off: "Off" },
) =>
  page
    .getByRole("button", {
      name: new RegExp(`^${literal(button.name)}: (?!${literal(button.off)}$)`),
    })
    .or(page.getByRole("img", { name, exact: true, includeHidden: true }));

/** Encrypts the clip with `passphrase` from its panel, which it closes after. */
export async function encryptClip(page: Page, passphrase: string) {
  await openPanelRow(page, "Encryption");
  await page.getByRole("textbox", { name: "Passphrase" }).fill(passphrase);
  await page.getByRole("button", { name: "Encrypt", exact: true }).click();
  await expect(encryptedShown(page)).toBeVisible();
  await closeClipPanel(page);
}

/**
 * Closes the clip's panel where it is a sheet (phones), as a person would to type again, and waits
 * until it left the page: asked for while it slides closed, it would be taken for open.
 */
async function closeClipPanel(page: Page, name = "Clip settings") {
  await page.keyboard.press("Escape");
  if (isPhone(page)) await expect(page.getByRole("dialog", { name })).toHaveCount(0);
}

/**
 * Opens the clip's settings' sheet (phones), from the bottom bar's button, named for it and then
 * the expiry it shows; from `lg` there is none, the header holding the settings.
 */
export async function openClipPanel(page: Page, name = "Clip settings") {
  const button = page.getByRole("button", { name: new RegExp(`^${name}`) });
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await expect(button).toHaveCount(0);
    return;
  }
  // The bar hides while the text holds focus on a touch screen: leave it, as a tap outside would.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await button.click();
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

/**
 * From `lg`, the header's button that opens the setting `title`, by the name it starts with: live
 * sync's badge opens the devices, the menu beside Copy link the links, each by its English name,
 * as the specs open them only in English. Any other setting's button starts with its own name
 * ("Encryption", or the page's language's).
 */
const HEADER_BUTTONS: Record<string, RegExp> = {
  Devices: /^Live/,
  More: /^More$/,
  "Read-only link": /^More ways to share/,
  "Write-only link": /^More ways to share/,
};

/** The settings whose page the share menu holds from `lg`. */
const LINK_TITLES = new Set(["Read-only link", "Write-only link"]);

/** The sheet's settings that show on their line, with no row to open. */
const SHEET_LINES = new Set(["More", "Burn after read"]);

/** Clicks `button` unless the panel it opens shows already. */
async function openOnce(button: ReturnType<Page["getByRole"]>) {
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
}

/**
 * Opens the clip's setting `title` ("Encryption", "Burn after read", "Devices", "Read-only link",
 * "More", or the page's language's), unless it is open already: on phones its row in the
 * settings' sheet; from `lg` its header button's panel and, for a link, its page of the share menu.
 */
export async function openPanelRow(page: Page, title: string, panelName = "Clip settings") {
  if (isPhone(page)) {
    if ((await page.getByRole("dialog", { name: panelName }).count()) === 0) {
      await openClipPanel(page, panelName);
    }
    // The sheet's own rows that open; Delete clip, which More holds from `lg`, is its last, and
    // burn after read is a switch on its line.
    if (!SHEET_LINES.has(title)) {
      await openOnce(page.getByRole("button", { name: new RegExp(`^${title}`) }));
    }
    return;
  }
  await openOnce(
    page.getByRole("button", { name: HEADER_BUTTONS[title] ?? new RegExp(`^${title}`) }),
  );
  if (!LINK_TITLES.has(title)) return;
  // A link's page of the share menu, from its first page.
  const back = page.getByRole("button", { name: "Back" });
  if ((await back.count()) > 0) await back.click();
  await page.getByRole("button", { name: new RegExp(`^${title}`) }).click();
}

/**
 * Waits until the clip counts `count` devices, two or more (one device's badge names no count):
 * from `lg` in live sync's badge, on phones in the settings' sheet's Devices row, closing the
 * sheet after.
 */
export async function expectDevices(page: Page, count: number) {
  if (count < 2) throw new Error("expectDevices counts two devices or more");
  // Not a count that only ends in it: 2 is not 12.
  const counted = new RegExp(`(?<!\\d)${count} devices`);
  if (!isPhone(page)) {
    await expect(page.getByRole("button", { name: /^Live/ })).toContainText(counted);
    return;
  }
  await openClipPanel(page);
  await expect(page.getByRole("button", { name: /^Devices/ })).toContainText(counted);
  await page.keyboard.press("Escape");
}

/**
 * Opens the expiry's card: in the clip's panel on phones (its sheet), under the header's expiry
 * button from `lg`, unless it is open already.
 */
export async function openExpiry(page: Page) {
  if (isPhone(page)) {
    await openClipPanel(page);
    return;
  }
  const chip = page.getByRole("button", { name: /^Expiry/ });
  if ((await chip.getAttribute("aria-expanded")) !== "true") await chip.click();
}

/** The time the expiry's card says the clip is deleted at, once open (`openExpiry`). */
export async function expiryShown(page: Page): Promise<string> {
  const card = page.getByRole("region", { name: "Expiry" });
  const words = (await card.getByText(/deleted at /).textContent()) ?? "";
  return /deleted at (.+)$/.exec(words)?.[1] ?? "";
}

/** The status line's word that the text is saved (in `main`: the announcer reads it too). */
export const saved = (page: Page) => page.getByRole("main").getByText("Saved", { exact: true });

/** A second device: its own browser context, so its own storage and owner tokens. */
export async function otherDevice(browser: Browser, url: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(url);
  return page;
}

/** Picks `file` in the file picker the button named `button` opens, as a person does. */
export async function pickFile(
  page: Page,
  button: string | RegExp,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button, exact: true }).click();
  await (await chooser).setFiles(file);
}

/** Attaches a text file and waits until it is stored and confirmed. */
export async function attach(page: Page, name: string, text: string) {
  await pickFile(page, "Attach files", {
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(text),
  });
  await expect(fileRow(page, name).getByRole("button", { name: "Preview" })).toBeVisible();
}

const fileRow = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

/** Opens the file's preview and waits for `text` in it. */
export async function expectPreview(page: Page, name: string, text: string) {
  await fileRow(page, name).getByRole("button", { name: "Preview" }).click();
  await expect(fileRow(page, name).getByText(text)).toBeVisible();
}

/**
 * Downloads the file from its row: the name the browser saves it under, its text, and the path
 * of the address the browser downloaded it from.
 */
export async function download(
  page: Page,
  name: string,
): Promise<{ name: string; text: string; from: string }> {
  const started = page.waitForEvent("download");
  await fileRow(page, name).getByRole("button", { name: "Download" }).click();
  const file = await started;
  return {
    name: file.suggestedFilename(),
    text: await readFile(await file.path(), "utf8"),
    from: new URL(file.url()).pathname,
  };
}

/** How the clip's settings name each kind of link a clip's creator gives. */
const LINK_NAMES = { read: "Read-only link", write: "Write-only link" } as const;

/**
 * Gives the clip a link of `kind` from its settings, resolving its full link as its Copy button
 * gives it: on an encrypted clip the server holds its secret sealed alone.
 */
export async function giveLink(page: Page, kind: keyof typeof LINK_NAMES): Promise<string> {
  const named = LINK_NAMES[kind];
  await openPanelRow(page, named);
  await page.getByRole("button", { name: `Create ${named.toLowerCase()}` }).click();
  const copy = page
    .getByRole("group", { name: `${named} 1` })
    .getByRole("button", { name: "Copy", exact: true });
  await expect(copy).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await copy.click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  // A phone's panel is a sheet over the text.
  if (isPhone(page)) await closeClipPanel(page);
  return link;
}

/** `giveLink`, of a read-only link. */
export const giveReadLink = (page: Page) => giveLink(page, "read");
