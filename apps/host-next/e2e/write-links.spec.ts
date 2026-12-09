import {
  clipLink,
  clipName,
  editor,
  encryptClip,
  giveLink,
  openPanelRow,
  saved,
  typeInEditor,
} from "@copypaste/e2e/clip-page";
import { expect, test } from "@copypaste/e2e/test";
import { type Page, type Request } from "@playwright/test";

// A clip sent into by its write-only link, end to end: the creator gives the link from the clip's
// panel, another device sends text by it, reading nothing of the clip and never naming it, and the
// creator's page merges what was sent into the text, until the link is turned off.

/** The field a write-only link's holder types what it sends into. */
const toSend = (page: Page) => page.getByRole("textbox", { name: "Text to send" });

/** Sends `text` from a write-only link's page, and waits until the page lists it as sent. */
async function sendFrom(page: Page, text: string) {
  await toSend(page).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("region", { name: "Sent from this tab" })).toContainText(text);
  await expect(toSend(page)).toHaveValue("");
}

test("takes what a write-only link's holder sends into the clip, which the holder never reads", async ({
  page,
  browser,
}) => {
  const name = clipName();
  await page.goto(clipLink(name));
  await typeInEditor(page, "kept words");
  await expect(saved(page)).toBeAttached();
  const link = await giveLink(page, "write");
  // Its kind's part and its secret alone: no part saying an unencrypted clip is encrypted.
  expect(link).toMatch(/#\.w1[\w-]+$/);
  expect(link).not.toContain(name);

  const sender = await (await browser.newContext()).newPage();
  const sent: Request[] = [];
  sender.on("request", (req) => sent.push(req));
  let sockets = 0;
  sender.on("websocket", () => sockets++);
  await sender.goto(link);
  await expect(sender.getByRole("heading", { name: "Send to a clip" })).toBeVisible();
  await sendFrom(sender, "sent in");

  // Merged into the text on the creator's page, a paragraph of its own.
  await expect(editor(page)).toHaveText(/kept words\s*sent in/);
  await expect(saved(page)).toBeAttached();
  // The holder read nothing of the clip, named it nowhere and joined no channel.
  await expect(sender.getByText("kept words")).toHaveCount(0);
  expect(sockets).toBe(0);
  for (const req of sent) {
    expect(req.url()).not.toContain(name);
    expect(await req.headerValue("x-clip-name")).toBeNull();
  }

  await openPanelRow(page, "Write-only link");
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Create write-only link" })).toBeVisible();
  await toSend(sender).fill("too late");
  await sender.getByRole("button", { name: "Send", exact: true }).click();
  await expect(sender.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
  await expect(sender.getByRole("button", { name: "Copy your text" })).toBeVisible();
});

test("seals what is sent into an encrypted clip, which only its key opens", async ({
  page,
  browser,
}) => {
  await page.goto(clipLink(clipName()));
  await typeInEditor(page, "kept words");
  await expect(saved(page)).toBeAttached();
  await encryptClip(page, "correct horse");
  const link = await giveLink(page, "write");
  // The link itself says its clip is encrypted: its holder sends nothing into it unsealed.
  expect(link).toMatch(/#\.w1[\w-]+\.e1$/);

  const sender = await (await browser.newContext()).newPage();
  const bodies: string[] = [];
  sender.on("request", (req) => bodies.push(req.postData() ?? ""));
  await sender.goto(link);
  await sendFrom(sender, "a secret sent in");

  await expect(editor(page)).toHaveText(/kept words\s*a secret sent in/);
  // Nothing the holder sent carried the text as written.
  expect(bodies.join("\n")).not.toContain("a secret sent in");
});

test("shows a write-only link's holder what it typed and hadn't sent, once its tab loads again", async ({
  page,
  browser,
}) => {
  await page.goto(clipLink(clipName()));
  await typeInEditor(page, "kept words");
  await expect(saved(page)).toBeAttached();
  const link = await giveLink(page, "write");

  const sender = await (await browser.newContext()).newPage();
  await sender.goto(link);
  await toSend(sender).fill("typed, not sent");
  // The tab asks before it is left while it holds unsent text.
  sender.once("dialog", (asked) => void asked.accept());
  await sender.reload();
  await expect(toSend(sender)).toHaveValue("typed, not sent");
  await sendFrom(sender, "typed, not sent");
  await expect(editor(page)).toHaveText(/kept words\s*typed, not sent/);
});
