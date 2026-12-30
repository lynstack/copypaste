import { readFile } from "node:fs/promises";
import {
  clipLink,
  clipName,
  openPanelRow,
  otherDevice,
  pickFile,
  saved,
  typeInEditor,
} from "@copypaste/e2e/clip-page";
import { expect, test } from "@copypaste/e2e/test";

// A file sent straight from one device on a clip to another: the invite, the code both people
// compare, the connection, and the file saved through the download worker, byte for byte.

test("sends a file straight to another device once both compared the code", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "a clip to send by");
  await expect(saved(page)).toBeAttached();
  const receiver = await otherDevice(browser, url);
  const bytes = Buffer.alloc(3 * 1024 * 1024, 7);
  await pickFile(page, "Send directly", {
    name: "film.bin",
    mimeType: "application/octet-stream",
    buffer: bytes,
  });
  // The one other device on the clip is chosen already, once it is listed.
  const picker = page.getByRole("dialog");
  await expect(picker.getByRole("radio")).toBeChecked();
  await picker.getByRole("button", { name: "Send invite" }).click();

  const invite = receiver.getByRole("dialog");
  await expect(invite).toContainText("Take this file directly?");
  await expect(invite).toContainText("film.bin");
  await invite.getByRole("button", { name: "Take it" }).click();

  // Each screen shows the code; the sender picks the one the receiver shows.
  const code = receiver.getByRole("dialog").locator(".font-mono");
  await expect(code).toHaveText(/^\d{3} \d{3}$/);
  const shown = await code.innerText();
  await receiver.getByRole("button", { name: "Same" }).click();
  const download = receiver.waitForEvent("download");
  await page.getByRole("dialog").getByRole("button", { name: shown }).click();

  const saving = await download;
  expect(saving.suggestedFilename()).toBe("film.bin");
  expect((await readFile(await saving.path())).equals(bytes)).toBe(true);
  await expect(page.getByText("Sent to")).toBeVisible();
  await expect(receiver.getByText("Saved to Downloads")).toBeVisible();
  // Kept in this device's history of the clip, across a reload.
  await page.reload();
  const kept = page.getByRole("listitem").filter({ hasText: "film.bin" });
  await expect(kept).toContainText("Sent");
});

test("tells both devices a code the sender says isn't shown", async ({ page, browser }) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "a clip to send by");
  await expect(saved(page)).toBeAttached();
  const receiver = await otherDevice(browser, url);
  await openPanelRow(page, "Devices");
  await pickFile(page, /^Send file to/, {
    name: "a.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("a"),
  });
  await receiver.getByRole("button", { name: "Take it" }).click();
  await page.getByRole("button", { name: "None of these" }).click();

  for (const device of [page, receiver]) {
    // By its name: the panel the file was sent from may still be sliding closed.
    await expect(device.getByRole("dialog", { name: /^The codes didn't match/ })).toBeVisible();
  }
});

test("offers to send directly a file too large to attach", async ({ page, browser }) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "a clip to send by");
  await expect(saved(page)).toBeAttached();
  const receiver = await otherDevice(browser, url);
  await pickFile(page, "Attach files", {
    name: "big.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(11 * 1024 * 1024, 1),
  });
  const picker = page.getByRole("dialog");
  await expect(picker).toContainText("big.bin is too large to attach");
  await expect(picker.getByRole("radio")).toBeChecked();
  await picker.getByRole("button", { name: "Send directly" }).click();
  await expect(receiver.getByRole("dialog")).toContainText("Take this file directly?");
});

test("says why a file too large to attach can't go directly on a burn-after-read clip", async ({
  page,
}) => {
  await page.goto(clipLink(clipName()));
  await openPanelRow(page, "Burn after read");
  await page
    .locator("label")
    .filter({ hasText: /burn after read/i })
    .click();
  await page.keyboard.press("Escape");
  await typeInEditor(page, "read me once");
  await expect(saved(page)).toBeAttached();
  await pickFile(page, "Attach files", {
    name: "big.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(11 * 1024 * 1024, 1),
  });
  await expect(
    page
      .getByRole("region", { name: "Notices" })
      .getByText(
        /^Skipped big\.bin: .* Nor can it be sent directly: a clip that burns after reading doesn't offer sending directly\.$/,
      ),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
