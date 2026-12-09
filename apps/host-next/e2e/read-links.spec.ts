import { API_PATHS, CLIP_SUBROUTES } from "@copypaste/core/paths";
import {
  attach,
  clipLink,
  clipName,
  download,
  editor,
  encryptClip,
  giveReadLink,
  openPanelRow,
  otherDevice,
  saved,
  typeInEditor,
} from "@copypaste/e2e/clip-page";
import { expect, test } from "@copypaste/e2e/test";
import { type Page, type Request } from "@playwright/test";

// A clip read by its read-only link, end to end: the creator gives the link from the clip's panel,
// another device follows the clip by it, live, never naming it, until the link is turned off.

/** A live-sync frame telling a channel's presence, on Supabase's Realtime or our server. */
const PRESENCE_FRAME = /"event":"presence_(state|diff)"|"type":"presence(-diff)?"/;

/**
 * Whether `frame` tells who is on a channel: a presence frame naming a device, whose payload
 * carries its ref (ours `presence_ref`, Supabase's `phx_ref`). One telling an events channel's
 * presence, which no device may track, names none.
 */
const namesADevice = (frame: string) =>
  PRESENCE_FRAME.test(frame) && /"(presence_ref|phx_ref)"/.test(frame);

/** The text a read-only link's holder is shown. */
const sharedText = (page: Page) => page.getByRole("textbox", { name: "Clip text" });

test("follows a clip live by its read-only link, which names it nowhere, until it is turned off", async ({
  page,
  browser,
}) => {
  const name = clipName();
  await page.goto(clipLink(name));
  await typeInEditor(page, "shared words");
  await expect(saved(page)).toBeAttached();
  const link = await giveReadLink(page);

  const reader = await (await browser.newContext()).newPage();
  const sent: Request[] = [];
  reader.on("request", (req) => sent.push(req));
  /** Every frame the reader's live-sync socket received. */
  const heard: string[] = [];
  reader.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => heard.push(String(payload))),
  );
  await reader.goto(link);
  await expect(sharedText(reader)).toHaveText("shared words");
  await expect(reader.getByText("View only")).toBeVisible();
  await expect(sharedText(reader)).toHaveAttribute("aria-readonly", "true");
  await expect(reader.getByRole("status")).toHaveText("Updates as it's typed");

  await typeInEditor(page, "shared words, then more");
  await expect(sharedText(reader)).toHaveText("shared words, then more");
  // It heard the typing, never who is on the clip: Supabase's presence events, or ours.
  expect(heard).not.toEqual([]);
  expect(heard.filter(namesADevice)).toEqual([]);
  for (const req of sent) {
    expect(req.url()).not.toContain(name);
    expect(await req.headerValue("x-clip-name")).toBeNull();
  }

  await openPanelRow(page, "Read-only link");
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Create read-only link" })).toBeVisible();
  await reader.reload();
  await expect(reader.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
});

/** Resolves once `page` asks for a live-sync grant: it is joining the clip's channels again. */
const joinsAgain = (page: Page) =>
  page.waitForRequest(
    (req) =>
      req.method() === "POST" && req.url().endsWith(`${API_PATHS.clip}${CLIP_SUBROUTES.realtime}`),
  );

/**
 * A live-sync frame carrying what a device typed or the server saved: its event named in JSON on
 * our server (`"event":"update"`), before its payload in Supabase's binary broadcast (`update{`).
 */
const TEXT_FRAME = /(update|saved)["{]/;

test("cuts off a read-only link's holder once it is turned off, its socket left open", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "shared words");
  await expect(saved(page)).toBeAttached();
  const link = await giveReadLink(page);
  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("shared words");

  const reader = await (await browser.newContext()).newPage();
  const heard: string[] = [];
  reader.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => heard.push(String(payload))),
  );
  await reader.goto(link);
  await expect(sharedText(reader)).toHaveText("shared words");
  await typeInEditor(page, "shared words, heard");
  await expect(sharedText(reader)).toHaveText("shared words, heard");
  expect(heard.filter((frame) => TEXT_FRAME.test(frame))).not.toEqual([]);
  // As one who keeps its token and socket would: it never learns the link is off, by any load.
  await reader.route(`**${API_PATHS.clip}${CLIP_SUBROUTES.byLink}`, (route) => route.abort());

  await openPanelRow(page, "Read-only link");
  // Each device joins the clip's new channels once it hears the link is off: typing sent before
  // still goes over the ones left (docs/architecture/live-sync.md).
  const moved = Promise.all([joinsAgain(page), joinsAgain(other)]);
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Create read-only link" })).toBeVisible();
  if ((await page.getByRole("dialog", { name: "Clip settings" }).count()) > 0) {
    await page.keyboard.press("Escape");
  }
  await moved;
  const heardBefore = heard.length;
  // Every device moved to the clip's new channels: typing still reaches them live.
  await typeInEditor(page, "shared words, heard, then private");
  await expect(editor(other)).toHaveText("shared words, heard, then private");
  await expect(saved(page)).toBeAttached();
  expect(heard.slice(heardBefore).filter((frame) => TEXT_FRAME.test(frame))).toEqual([]);
  await expect(sharedText(reader)).toHaveText("shared words, heard");
});

test("reads an encrypted clip by its read-only link, which the server never reads", async ({
  page,
  browser,
}) => {
  await page.goto(clipLink(clipName()));
  await typeInEditor(page, "sealed words");
  await expect(saved(page)).toBeAttached();
  await encryptClip(page, "a passphrase");
  await attach(page, "notes.txt", "file words");
  const link = await giveReadLink(page);
  // The link itself says its clip is encrypted: its holder reads nothing handed over unsealed.
  expect(link).toMatch(/#\.r1[\w-]+\.e1$/);

  const reader = await (await browser.newContext()).newPage();
  /** Every answer the reader's page got from the API, as text. */
  const answers: Promise<string>[] = [];
  reader.on("response", (res) => {
    if (res.url().includes(API_PATHS.clip)) answers.push(res.text().catch(() => ""));
  });
  await reader.goto(link);
  await expect(sharedText(reader)).toHaveText("sealed words");
  await expect(reader.getByText("notes.txt")).toBeVisible();
  expect(await download(reader, "notes.txt")).toMatchObject({
    name: "notes.txt",
    text: "file words",
  });
  await typeInEditor(page, "sealed words, then more");
  await expect(sharedText(reader)).toHaveText("sealed words, then more");
  // The server answered it ciphertext alone: never the text, nor a file's name.
  for (const answer of await Promise.all(answers)) {
    expect(answer).not.toContain("sealed words");
    expect(answer).not.toContain("notes.txt");
  }
});

test("lets another device holding the clip's name copy its read-only link, but not change it", async ({
  page,
  browser,
}) => {
  const url = clipLink(clipName());
  await page.goto(url);
  await typeInEditor(page, "for another device");
  await expect(saved(page)).toBeAttached();
  await giveReadLink(page);

  const other = await otherDevice(browser, url);
  await expect(editor(other)).toHaveText("for another device");
  await openPanelRow(other, "Read-only link");
  await expect(other.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
  await expect(other.getByRole("button", { name: "New link" })).toHaveCount(0);
});
