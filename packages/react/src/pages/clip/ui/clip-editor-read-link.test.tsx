// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { defined } from "@copypaste/vitest-config";
import { fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { setClientConfig } from "#/shared/config";
import { MESSAGES } from "#/shared/i18n";
import {
  broadcast,
  eventually,
  openPanelRows,
  openTab,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { handOverKey } from "../test/fake-crypto";
import {
  fakeContentKey,
  fakeLinkSecretsKey,
  fakeOpenSecret,
  fakeReadSlotKey,
  fakeUnwrapContentKey,
  idOfKey,
  rootOfKeyId,
} from "../test/fake-keys";
import { clipFixture, encryptedClip, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";

setupClipEditorTests();

const body = () => within(document.body);
const KEY_ID = "keyidkeyidkeyid0";

/** The panel's read-only link row, opened. */
async function readLinkRow() {
  await eventually(() => body().getByRole("button", { name: /^Read-only link/ }));
  openPanelRows("Read-only link");
  return body();
}

/** The read-only link the row gives to copy, read off its copy button; null: none. */
const copied = () => body().queryByRole("button", { name: "Copy" });

/** The secret of the clip's one read-only link, as the server keeps it. */
const secretKept = () => world.links.map((l) => l.secret);

describe("ClipEditor's read-only link", () => {
  // [the host's realtime driver setting, whether the row promises changes as they're typed]
  it.each([
    ["supabase", true],
    ["none", false],
    // Unset: no driver is the default.
    [undefined, false],
  ])("says what its holder sees on a host whose live sync is %j", async (realtimeDriver, live) => {
    setClientConfig({ basePath: "", ...(realtimeDriver ? { realtimeDriver } : {}) });
    world.clip = clipFixture({ content: "hello" });
    openTab();
    const row = await readLinkRow();
    const about = MESSAGES.en.links.panel.of.read;
    await row.findByText(about.about(live));
    expect(about.about(true)).not.toBe(about.about(false));
    expect(row.queryByText(/as it's typed/) !== null).toBe(live);
  });

  it("gives one to the clip's creator, kept by the server, its full link to copy", async () => {
    world.clip = clipFixture({ content: "hello" });
    openTab();
    const row = await readLinkRow();
    fireEvent.click(await row.findByRole("button", { name: "Create read-only link" }));
    await eventually(() => expect(copied()).not.toBeNull());
    expect(world.links).toEqual([
      { linkId: expect.any(String), kind: "read", secret: expect.any(String), keyId: null },
    ]);
    expect(world.clip.version).toBe(2);
    // The link holds the secret after an empty name: it never names the clip.
    expect(row.getByRole("button", { name: /^Read-only link/ }).textContent).toContain("On");
  });

  it("counts the clip's links on its row before the row opens and loads them", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "read",
        secret: "AbC_-9xyzXYZ0123456789",
        keyId: null,
      },
    ];
    openTab();
    const line = await eventually(() =>
      body().getByRole("button", { name: /^Read-only link/, expanded: false }),
    );
    await eventually(() => expect(line.textContent).toBe("Read-only linksOn"));
  });

  it("gives a new one in place of the old, saying first the old stops working, then turns it off", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "read",
        secret: "AbC_-9xyzXYZ0123456789",
        keyId: null,
      },
    ];
    openTab();
    const row = await readLinkRow();
    fireEvent.click(await row.findByRole("button", { name: "New link" }));
    row.getByText("The link shared before stops working.");
    fireEvent.click(row.getByRole("button", { name: "New link" }));
    await eventually(() => expect(secretKept()).not.toEqual(["AbC_-9xyzXYZ0123456789"]));
    expect(world.links).toHaveLength(1);

    fireEvent.click(row.getByRole("button", { name: "Turn off" }));
    row.getByText("Anyone with this link can no longer open the clip.");
    fireEvent.click(row.getByRole("button", { name: "Turn off" }));
    await eventually(() => expect(world.links).toEqual([]));
    await row.findByRole("button", { name: "Create read-only link" });
  });

  it("shows the links its newest load lists, whichever answers last", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "read",
        secret: "AbC_-9xyzXYZ0123456789",
        keyId: null,
      },
    ];
    const releaseFirst = holdAt("linksGate");
    openTab();
    const row = await readLinkRow();
    // Turned off on another device, whose news this tab hears while its first list is on its way.
    world.links = [];
    world.clip = { ...world.clip, version: 2 };
    const releaseSecond = holdAt("linksGate");
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(world.gets).toBe(3));
    await releaseSecond();
    await row.findByRole("button", { name: "Create read-only link" });
    await releaseFirst();
    expect(copied()).toBeNull();
    row.getByRole("button", { name: "Create read-only link" });
  });

  it("says when the clip's links couldn't load, and keeps a change asked unmade when cancelled", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.failLinks = true;
    openTab();
    const row = await readLinkRow();
    await row.findByText("Couldn't load this clip's links.");

    world.failLinks = false;
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "read",
        secret: "AbC_-9xyzXYZ0123456789",
        keyId: null,
      },
    ];
    world.clip = { ...world.clip, version: 2 };
    broadcast({ event: "changed", payload: {} });
    fireEvent.click(await row.findByRole("button", { name: "Turn off" }));
    fireEvent.click(row.getByRole("button", { name: "Cancel" }));
    row.getByRole("button", { name: "New link" });
    expect(world.links).toHaveLength(1);
  });

  it("gives anyone else with the clip's name its link to copy, and no way to change it", async () => {
    world.clip = clipFixture({ content: "hello", isOwner: false });
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "read",
        secret: "AbC_-9xyzXYZ0123456789",
        keyId: null,
      },
    ];
    openTab();
    await readLinkRow();
    await eventually(() => expect(copied()).not.toBeNull());
    expect(body().queryByRole("button", { name: "New link" })).toBeNull();
    expect(body().queryByRole("button", { name: "Turn off" })).toBeNull();
  });

  it("gives one once whatever lost response, the write sent again under its key", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.loseNextAnswer = true;
    openTab();
    const row = await readLinkRow();
    fireEvent.click(await row.findByRole("button", { name: "Create read-only link" }));
    await eventually(() => expect(copied()).not.toBeNull());
    expect(world.links).toHaveLength(1);
    // Answered for good, by its copy sent again: nothing failed.
    expect(row.queryByRole("alert")).toBeNull();
  });

  it("says why the server gave none", async () => {
    world.clip = clipFixture({ content: "hello" });
    // Turned burn-after-read on elsewhere, which this tab hasn't heard: the server refuses.
    openTab();
    const row = await readLinkRow();
    world.clip = { ...world.clip, burnAfterRead: true };
    fireEvent.click(await row.findByRole("button", { name: "Create read-only link" }));
    await row.findByRole("alert");
    expect(world.links).toEqual([]);
  });

  it("offers none on a clip that burns after reading", async () => {
    world.clip = clipFixture({ content: "x", burnAfterRead: true });
    openTab();
    await eventually(() => body().getByRole("button", { name: /^Expiry/ }));
    expect(body().queryByRole("button", { name: /^Read-only link/ })).toBeNull();
  });

  it("says it can't give an encrypted clip's link whose sealed secret the clip's key doesn't open", async () => {
    handOverKey();
    world.clip = encryptedClip();
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "read",
        secret: `${"B".repeat(66)}==`,
        keyId: KEY_ID,
      },
    ];
    openTab();
    const row = await readLinkRow();
    await row.findByText("Couldn't load this clip's links.");
    expect(copied()).toBeNull();
  });

  it("gives an encrypted clip's, its secret sealed under the clip's key beside a read slot it opens", async () => {
    handOverKey();
    world.clip = encryptedClip();
    openTab();
    const row = await readLinkRow();
    fireEvent.click(await row.findByRole("button", { name: "Create read-only link" }));
    await eventually(() => expect(copied()).not.toBeNull());
    const [link] = world.links;
    expect(link).toMatchObject({ kind: "read", keyId: KEY_ID });
    // The clip key's links' secrets key opens its secret, which opens its read slot to the clip's
    // content key alone.
    const root = rootOfKeyId(KEY_ID);
    const content = fakeContentKey(root);
    const label = { keyId: KEY_ID, linkId: defined(link).linkId, kind: "read" as const };
    const secret = fakeOpenSecret(fakeLinkSecretsKey(root), defined(link).secret, label);
    // Its link says the clip is encrypted, so its holder reads nothing handed over as written.
    const shown = body().queryByText(/\/clip#\.r1/)?.textContent;
    expect(shown).toMatch(new RegExp(`/clip#\\.r1${secret}\\.e1$`));
    const slot = defined(world.readSlots.get(defined(link).linkId));
    const read = fakeUnwrapContentKey(fakeReadSlotKey(secret), slot, KEY_ID);
    expect(idOfKey.get(read)).toBe(idOfKey.get(content));
  });
});
