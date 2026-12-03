// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { defined } from "@copypaste/vitest-config";
import { fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import {
  broadcast,
  eventually,
  openPanelRows,
  expectConverged,
  openTab,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { tabKeysHere } from "../test/fake-crypto";
import {
  fakeContentKey,
  fakeLinkSecretsKey,
  fakeOpenSecret,
  fakeReadSlotKey,
  fakeSealSecret,
  fakeUnwrapContentKey,
  idOfKey,
  rootOfKeyId,
} from "../test/fake-keys";
import { clipWithState } from "../test/fake-server-text";
import {
  CLIP_PASSPHRASE,
  channelMarkOf,
  clipFixture,
  encryptedClip,
  storedClip,
  world,
} from "../test/fake-world";
import { flushPending, untilJoinedAndCaughtUp } from "../test/waits";

setupClipEditorTests();

// Every change of a clip's key gives each of its links a new one under the new key (N3), so no
// link shared before opens it after: the read-only link's holder is cut off with the old key.

const KEY_ID = "keyidkeyidkeyid0";
const OLD_SECRET = "AbC_-9xyzXYZ0123456789";
const OLD_LINK_ID = "77777777-7777-4777-8777-777777777777";
const body = () => within(document.body);

/** The clip's one link, which the test expects of `kind`. */
const onlyLink = () => {
  expect(world.links).toHaveLength(1);
  return defined(world.links[0]);
};

/**
 * Whether the read-only `link` is under the key the tab holds now: its secret opens under that
 * key's links' secrets key, and opens its read slot to that key's content key; its secret.
 */
function expectUnderHeldKey(link: { linkId: string; secret: string; keyId: string | null }) {
  const held = tabKeysHere().held("my-clip");
  if (!held) throw new Error("The tab holds no key of the clip");
  expect(link.keyId).toBe(held.keyId);
  const label = { keyId: held.keyId, linkId: link.linkId, kind: "read" as const };
  const secret = fakeOpenSecret(fakeLinkSecretsKey(held.root), link.secret, label);
  const slot = defined(world.readSlots.get(link.linkId));
  const read = fakeUnwrapContentKey(fakeReadSlotKey(secret), slot, held.keyId);
  expect(idOfKey.get(read)).toBe(idOfKey.get(fakeContentKey(held.root)));
  return secret;
}

describe("ClipEditor changing a clip's key, its links", () => {
  it("gives the clip's read-only link a new one under the new passphrase's key, said first", async () => {
    const root = rootOfKeyId(KEY_ID);
    const sealed = fakeSealSecret(fakeLinkSecretsKey(root), OLD_SECRET, {
      keyId: KEY_ID,
      linkId: OLD_LINK_ID,
      kind: "read",
    });
    world.clip = encryptedClip();
    world.links = [{ linkId: OLD_LINK_ID, kind: "read", secret: sealed, keyId: KEY_ID }];
    window.history.replaceState(null, "", "/clip#my-clip");
    const a = openTab();
    await a.unlock(CLIP_PASSPHRASE);
    await eventually(() => expect(a.text()).toBe("hello"));
    await untilJoinedAndCaughtUp();
    const user = setupUser();
    openPanelRows("Encryption");
    // Said before the change: the link shared before stops working.
    body().getByText(MESSAGES.en.clip.encryption.linksRenewed);
    const opensWith = within(body().getByRole("group", { name: "Opens with" }));
    await user.click(opensWith.getByRole("button", { name: "Change" }));
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");

    await eventually(() => expect(storedClip().keyId).not.toBe(KEY_ID));
    const link = onlyLink();
    expect(link.linkId).not.toBe(OLD_LINK_ID);
    expect(expectUnderHeldKey(link)).not.toBe(OLD_SECRET);
  });

  it("says first, as encryption is removed, that the read-only link gets a new one", async () => {
    const root = rootOfKeyId(KEY_ID);
    const sealed = fakeSealSecret(fakeLinkSecretsKey(root), OLD_SECRET, {
      keyId: KEY_ID,
      linkId: OLD_LINK_ID,
      kind: "read",
    });
    world.clip = encryptedClip();
    world.links = [{ linkId: OLD_LINK_ID, kind: "read", secret: sealed, keyId: KEY_ID }];
    const a = openTab();
    await a.unlock(CLIP_PASSPHRASE);
    await eventually(() => expect(a.text()).toBe("hello"));
    const user = setupUser();
    openPanelRows("Encryption");
    await user.click(body().getByRole("button", { name: "Remove encryption" }));
    const confirm = body().getByRole("button", { name: "Remove" }).closest('[role="group"]');
    expect(confirm?.textContent).toContain(MESSAGES.en.clip.encryption.linksRenewed);
  });

  it("says first, though the clip's news of it was lost, the link it just gave gets a new one", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.announcementsLost = true;
    openTab();
    await eventually(() => body().getByRole("button", { name: /^Read-only link/ }));
    openPanelRows("Read-only link");
    fireEvent.click(await body().findByRole("button", { name: "Create read-only link" }));
    await eventually(() => body().getByRole("button", { name: "Copy" }));
    expect(storedClip().version).toBe(2);
    openPanelRows("Encryption");
    body().getByText(MESSAGES.en.clip.encryption.linksRenewed);
  });

  it("says nothing of a link it gave once another device turned it off, as the clip loads", async () => {
    world.clip = clipFixture({ content: "hello" });
    openTab();
    await eventually(() => body().getByRole("button", { name: /^Read-only link/ }));
    openPanelRows("Read-only link");
    fireEvent.click(await body().findByRole("button", { name: "Create read-only link" }));
    await eventually(() => body().getByRole("button", { name: "Copy" }));
    openPanelRows("Encryption");
    body().getByText(MESSAGES.en.clip.encryption.linksRenewed);
    // Turned off on another device, which this tab hears of and loads.
    world.links = [];
    world.clip = { ...storedClip(), version: storedClip().version + 1 };
    broadcast({ event: "changed", payload: {} });
    await eventually(() =>
      expect(body().queryByText(MESSAGES.en.clip.encryption.linksRenewed)).toBeNull(),
    );
  });

  it("gives an unencrypted clip's read-only link a new one in the key's form once encrypted", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [{ linkId: OLD_LINK_ID, kind: "read", secret: OLD_SECRET, keyId: null }];
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await a.encrypt("a passphrase");
    await eventually(() => expect(storedClip().encrypted).toBe(true));
    const link = onlyLink();
    // Its channels moved with its links.
    expect(storedClip().channel).toBe(channelMarkOf(world.links));
    expect(link.linkId).not.toBe(OLD_LINK_ID);
    expect(expectUnderHeldKey(link)).not.toBe(OLD_SECRET);
  });

  it("gives a link given on another device a new one too, as the tab learned of it", async () => {
    world.clip = clipWithState();
    const a = openTab();
    const b = openTab();
    await expectConverged("hello", a, b);
    // Given on another device, its news lost; this tab learns of it as it takes b's text after.
    world.links = [{ linkId: OLD_LINK_ID, kind: "read", secret: OLD_SECRET, keyId: null }];
    world.clip = { ...storedClip(), version: storedClip().version + 1 };
    b.type("hello there");
    await expectConverged("hello there", a, b);
    await a.encrypt("a passphrase");
    await eventually(() => expect(storedClip().encrypted).toBe(true));
    expect(world.rekeys.map((r) => r.links.length)).toEqual([1]);
    expectUnderHeldKey(onlyLink());
    expect(a.text()).toBe("hello there");
  });

  it("loads the clip and sends the change again when refused as replacing other links", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [{ linkId: OLD_LINK_ID, kind: "read", secret: OLD_SECRET, keyId: null }];
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.linksChangedRekeys = 1;
    const gets = world.gets;
    await a.encrypt("a passphrase");
    await eventually(() => expect(storedClip().encrypted).toBe(true));
    await flushPending();
    // Loaded once for the refusal, and once as every key change lands, refused first or not.
    expect(world.gets - gets).toBe(2);
    expect(world.rekeys).toHaveLength(2);
    expectUnderHeldKey(onlyLink());
    expect(a.text()).toBe("hello");
  });
});
