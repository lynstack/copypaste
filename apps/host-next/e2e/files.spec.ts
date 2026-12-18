import { FILE_CHUNK_BYTES } from "@copypaste/core/limits";
import { CLIP_SUBROUTES, clipFileRoute, DOWNLOADS_FOLDER } from "@copypaste/core/paths";
import {
  attach,
  clipLink,
  clipName,
  download,
  editor,
  encryptClip,
  expectPreview,
  getClipApi,
  isClipApiCall,
  keyProofOf,
  openPanelRow,
  otherDevice,
  saved,
  typeInEditor,
} from "@copypaste/e2e/clip-page";
import { sitePath } from "@copypaste/e2e/servers";
import { expect, test } from "@copypaste/e2e/test";

// Attached files end to end: the browser, the API, the database and the local stack's Storage
// as the S3 store (`STORAGE_DRIVER=s3`, set in playwright.config.ts).

/** The address of a download the page streams through its worker, never the store's. */
const FROM_THE_WORKER = new RegExp(`^${sitePath(`/${DOWNLOADS_FOLDER}`)}[0-9a-f-]{36}$`);

test("attaches a file that another device previews and downloads", async ({ page, browser }) => {
  const name = clipName();
  const url = clipLink(name);
  await page.goto(url);
  await typeInEditor(page, "see the attachment");
  await expect(saved(page)).toBeAttached();
  await attach(page, "notes.txt", "stored in the S3 store");

  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("see the attachment");
  await expectPreview(other, "notes.txt", "stored in the S3 store");
  expect(await download(other, "notes.txt")).toEqual({
    name: "notes.txt",
    text: "stored in the S3 store",
    from: expect.stringMatching(FROM_THE_WORKER),
  });
});

test("downloads an encrypted file of several chunks as a stream, under its own name", async ({
  page,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "a large attachment");
  await expect(saved(page)).toBeAttached();
  await encryptClip(page, "correct horse");
  // Three whole chunks and a part of a fourth, each line telling where it is.
  const lines = Array.from({ length: (3.5 * FILE_CHUNK_BYTES) / 16 }, (_, i) =>
    `line ${i}`.padEnd(15, "."),
  );
  const text = `${lines.join("\n")}\n`;
  await attach(page, "tệp lớn (1).txt", text);

  const downloaded = await download(page, "tệp lớn (1).txt");
  expect(downloaded.from).toMatch(FROM_THE_WORKER);
  // Safari hands a name over with its accents apart from their letters (NFD).
  expect(downloaded.name.normalize("NFC")).toBe("tệp lớn (1).txt".normalize("NFC"));
  expect(downloaded.text).toBe(text);
  // Still on its page, which nothing left: the download ran in a frame of its own.
  await expect(editor(page)).toHaveText("a large attachment");
});

// A browser drops the focus of a button once it is disabled, which jsdom does at no fixed moment.
test("keeps focus while a file is removed from the keyboard, then on the files' heading", async ({
  page,
}) => {
  await page.goto(clipLink(clipName()));
  await typeInEditor(page, "two attachments");
  await expect(saved(page)).toBeAttached();
  await attach(page, "first.txt", "stays");
  await attach(page, "second.txt", "goes");
  let letGo!: () => void;
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/clip/**", async (route) => {
    if (route.request().method() === "DELETE") await held;
    await route.fallback();
  });

  const row = page.getByRole("listitem").filter({ hasText: "second.txt" });
  const remove = row.getByRole("button").last();
  await remove.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(remove).toHaveAttribute("aria-disabled", "true");
  await expect(remove).toBeFocused();

  letGo();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Attached/ })).toBeFocused();
});

test("stores only ciphertext for a file in an encrypted clip", async ({ page, browser }) => {
  const name = clipName();
  const url = clipLink(name);
  await page.goto(url);
  await typeInEditor(page, "encrypted words");
  await expect(saved(page)).toBeAttached();
  await encryptClip(page, "correct horse");

  const registered = page.waitForResponse((res) =>
    isClipApiCall(res.request(), "POST", name, CLIP_SUBROUTES.files),
  );
  await attach(page, "secret.txt", "plaintext the store never sees");
  // The bytes as the store holds them, fetched without the app's decryption, by a link asked for
  // with the clip's key's proof, which the page sends with each call about the clip.
  const registration = await registered;
  const proof = keyProofOf(registration.request());
  expect(proof).toMatch(/^[\w-]{43}$/);
  const { fileId } = (await registration.json()) as { fileId: string };
  expect((await getClipApi(page.request, name, clipFileRoute(fileId))).status()).toBe(403);
  const link = await getClipApi(page.request, name, clipFileRoute(fileId), proof);
  const stored = await page.request.get(((await link.json()) as { url: string }).url);
  expect(stored.ok()).toBe(true);
  const bytes = (await stored.body()).toString("latin1");
  expect(bytes.length).toBeGreaterThan("plaintext the store never sees".length);
  expect(bytes).not.toContain("plaintext");

  const other = await otherDevice(browser, url);
  await other.getByRole("textbox", { name: "Passphrase" }).fill("correct horse");
  await other.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(other)).toHaveText("encrypted words");
  await expectPreview(other, "secret.txt", "plaintext the store never sees");
});

test("gives the reader of a burn-after-read clip its files", async ({ page, browser }) => {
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
  await attach(page, "once.txt", "a file read once");

  const reader = await otherDevice(browser, url);
  await reader.getByRole("button", { name: "Reveal clip" }).click();
  await expect(editor(reader)).toHaveText("read me once");
  await expectPreview(reader, "once.txt", "a file read once");
  expect((await download(reader, "once.txt")).text).toBe("a file read once");
});
