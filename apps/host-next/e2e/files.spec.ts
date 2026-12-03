import { CLIP_SUBROUTES, clipFileRoute } from "@copypaste/core/paths";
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
  openClipPanel,
  otherDevice,
  saved,
  typeInEditor,
} from "@copypaste/e2e/clip-page";
import { expect, test } from "@playwright/test";

// Attached files end to end: the browser, the API, the database and the local stack's Storage
// as the S3 store (`STORAGE_DRIVER=s3`, set in playwright.config.ts).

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
  });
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
  await openClipPanel(page);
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
