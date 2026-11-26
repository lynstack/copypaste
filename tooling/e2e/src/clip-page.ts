import { readFile } from "node:fs/promises";
import { clipLinkPath } from "@copypaste/core/clip-link";
import { API_PATHS } from "@copypaste/core/paths";
import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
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
export const clipLink = (name: string) => sitePath(clipLinkPath(name));

/**
 * GETs the API's route about the clip `name`, as the page asks it: at `route` (`""` the clip's
 * own, else one of `CLIP_SUBROUTES`) below `API_PATHS.clip`, the name in its header.
 */
export const getClipApi = (request: APIRequestContext, name: string, route = "") =>
  request.get(sitePath(`${API_PATHS.clip}${route}`), {
    headers: { [CLIP_NAME_HEADER]: encodeURIComponent(name) },
  });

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
 * and the words land beside the old text instead of over it. No words are lost either way.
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

/** Encrypts the clip with `passphrase` from its panel, which it closes after. */
export async function encryptClip(page: Page, passphrase: string) {
  await openClipPanel(page);
  await page.getByRole("button", { name: /encrypt with passphrase/i }).click();
  await page.getByRole("textbox", { name: "Passphrase" }).fill(passphrase);
  await page.getByRole("button", { name: "Encrypt" }).click();
  await expect(page.getByText("Encrypted", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
}

/** Opens the clip's panel where it is a sheet (phones); from `lg` it is a column, shown. */
export async function openClipPanel(page: Page, name = "This clip") {
  const button = page.getByRole("button", { name, exact: true });
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await expect(button).toHaveCount(0);
    return;
  }
  await button.click();
}

/** The live region that tells screen readers the text is saved. */
export const saved = (page: Page) => page.getByRole("status").filter({ hasText: /^Saved$/ });

/** A second device: its own browser context, so its own storage and owner tokens. */
export async function otherDevice(browser: Browser, url: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(url);
  return page;
}

/** Attaches a text file and waits until it is stored and confirmed. */
export async function attach(page: Page, name: string, text: string) {
  await page.locator('input[type="file"]').setInputFiles({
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

/** Downloads the file from its row: the name the browser saves it under, and its text. */
export async function download(page: Page, name: string): Promise<{ name: string; text: string }> {
  const started = page.waitForEvent("download");
  await fileRow(page, name).getByRole("button", { name: "Download" }).click();
  const file = await started;
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
}
