// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  eventually,
  linkLine,
  openPanelRows,
  openShareMenu,
  openTab,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { handOverKey } from "../test/fake-crypto";
import {
  fakeEntryKeyMac,
  fakeLinkSecretsKey,
  fixtureEntryKey,
  fakeOpenSecret,
  rootOfKeyId,
} from "../test/fake-keys";
import { clipFixture, encryptedClip, world } from "../test/fake-world";

setupClipEditorTests();

const body = () => within(document.body);
const KEY_ID = "keyidkeyidkeyid0";

/** The panel's write-only link row, opened. */
async function writeLinkRow() {
  await eventually(() => linkLine("Write-only link"));
  await openPanelRows("Write-only link");
  return body();
}

/** The one link the open row shows, as its text gives it. */
const shownLink = () => body().queryByText(/\/clip#\.[rw]1/)?.textContent ?? null;

describe("ClipEditor's write-only link", () => {
  it("gives one to the clip's creator, beside its read-only links, its link naming no clip", async () => {
    world.clip = clipFixture({ content: "hello" });
    openTab();
    const row = await writeLinkRow();
    await row.findByText(/can send text into this clip/);
    fireEvent.click(await row.findByRole("button", { name: "Create write-only link" }));
    await eventually(() => expect(shownLink()).not.toBeNull());
    const [link] = world.links;
    expect(world.links).toEqual([
      { linkId: expect.any(String), kind: "write", secret: expect.any(String), keyId: null },
    ]);
    // Its secret after an empty name, as a write-only link's part: it never names the clip.
    expect(shownLink()).toMatch(new RegExp(`/clip#\\.w1${defined(link).secret}$`));
    row.getByRole("group", { name: "Write-only link 1" });
    expect((await linkLine("Write-only link")).textContent).toContain("On");
    // The read-only links' row counts none of it.
    expect((await linkLine("Read-only link")).textContent).toContain("Off");
    // Neither a read slot nor a code of an entry key, which an unencrypted clip has none of.
    expect([...world.readSlots, ...world.entryKeyMacs]).toEqual([]);
  });

  it("gives each up to the site's most write-only links, whatever its most read-only links", async () => {
    const most = TEST_SITE_LIMITS.maxWriteLinks;
    world.clip = clipFixture({ content: "hello" });
    openTab();
    const row = await writeLinkRow();
    for (let n = 1; n <= most; n++) {
      fireEvent.click(await row.findByRole("button", { name: "Create write-only link" }));
      await eventually(() => expect(world.links).toHaveLength(n));
      await eventually(() => row.getByRole("group", { name: `Write-only link ${n}` }));
    }
    expect(row.queryByRole("button", { name: "Create write-only link" })).toBeNull();
    row.getByText(
      `A clip can have ${most} write-only links at once on this site. Turn one off to create another.`,
    );
  });

  it("gives an encrypted clip's its code of the clip's entry public key, and no read slot", async () => {
    handOverKey();
    world.clip = encryptedClip();
    openTab();
    const row = await writeLinkRow();
    fireEvent.click(await row.findByRole("button", { name: "Create write-only link" }));
    await eventually(() => expect(shownLink()).not.toBeNull());
    const link = defined(world.links[0]);
    expect(link).toMatchObject({ kind: "write", keyId: KEY_ID });
    const label = { keyId: KEY_ID, linkId: link.linkId, kind: "write" as const };
    const secret = fakeOpenSecret(fakeLinkSecretsKey(rootOfKeyId(KEY_ID)), link.secret, label);
    // Its link says the clip is encrypted, so its holder sends nothing into it as written.
    expect(shownLink()).toMatch(new RegExp(`/clip#\\.w1${secret}\\.e1$`));
    const { publicKey } = fixtureEntryKey(KEY_ID);
    expect([...world.entryKeyMacs]).toEqual([
      [link.linkId, fakeEntryKeyMac(secret, publicKey, KEY_ID)],
    ]);
    expect([...world.readSlots]).toEqual([]);
  });

  it("gives no link of an encrypted clip whose entry key the site swapped for another, and says so", async () => {
    handOverKey();
    world.clip = encryptedClip();
    // The site names a public key of its own beside the clip's wrapped private key.
    world.entryKeys.set(KEY_ID, {
      ...fixtureEntryKey(KEY_ID),
      publicKey: fixtureEntryKey("another-key-id00").publicKey,
    });
    openTab();
    const row = await writeLinkRow();
    fireEvent.click(await row.findByRole("button", { name: "Create write-only link" }));
    await row.findByRole("alert");
    expect(world.links).toEqual([]);
    expect([...world.entryKeys.keys()]).toEqual([KEY_ID]);
    expect([...world.entryKeyMacs]).toEqual([]);
  });

  it("says, before turning one off, that its holders can no longer send into the clip", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "write",
        secret: "AbC_-9xyzXYZ0123456789",
        keyId: null,
      },
    ];
    openTab();
    const row = await writeLinkRow();
    fireEvent.click(await row.findByRole("button", { name: "Turn off" }));
    row.getByText("Anyone with this link can no longer send into the clip.");
    fireEvent.click(row.getByRole("button", { name: "Turn off" }));
    await eventually(() => expect(world.links).toEqual([]));
    await eventually(async () =>
      expect((await linkLine("Write-only link")).textContent).toContain("Off"),
    );
  });

  it("says, as its encryption changes, that a clip holding only a write-only link gets a new one", async () => {
    handOverKey();
    world.clip = encryptedClip();
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-777777777777",
        kind: "write",
        secret: "x",
        keyId: KEY_ID,
      },
    ];
    world.clip = {
      ...world.clip,
      links: [{ linkId: world.links[0]?.linkId ?? "", kind: "write" }],
    };
    openTab();
    await eventually(() => body().getByRole("button", { name: /^Encryption/ }));
    await openPanelRows("Encryption");
    await eventually(() => body().getByText(/gives each read-only and write-only link a new one/));
  });

  it("offers none on a clip that burns after reading", async () => {
    world.clip = clipFixture({ content: "hello", burnAfterRead: true });
    openTab();
    await eventually(() => body().getByRole("button", { name: /^Burn after read/ }));
    await openShareMenu();
    expect(body().queryByRole("button", { name: /^Write-only link/ })).toBeNull();
  });
});
