// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { within } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import { KDF_ITERATIONS } from "#/shared/config";
import { MESSAGES } from "#/shared/i18n";
import { MAX_MERGE_ATTEMPTS } from "../model/text/refused-save";
import {
  broadcast,
  eventually,
  openPanelRows,
  openTab,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { contentKeyOf, linkClip, newTab, tabKeysHere } from "../test/fake-crypto";
import {
  fakeUnwrapFileKey,
  fakeWrapFileKey,
  linkSlotOf,
  PASSPHRASE_SALT,
  passphraseSlotOf,
} from "../test/fake-keys";
import { serverContent } from "../test/fake-server-text";
import {
  ATTACHED_FILE,
  CLIP_PASSPHRASE,
  encryptedClip,
  LINK_SECRET,
  storedClip,
  world,
} from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { flushPending, untilJoinedAndCaughtUp } from "../test/waits";

setupClipEditorTests();

const KEY_ID = "keyidkeyidkeyid0";
const body = () => within(document.body);
/** The panel's ways to open the clip, its encryption row opened first. */
const opensWith = async () => {
  await openPanelRows("Encryption");
  return within(body().getByRole("group", { name: "Opens with" }));
};
const passphraseField = () => body().getByLabelText<HTMLInputElement>("Passphrase");
const kinds = () => storedClip().keySlots.map((slot) => slot.kind);
/** The secret the address bar's link carries for the clip; null: none. */
const secretInAddressBar = () => /\.k1([\w-]+)$/.exec(window.location.hash)?.[1] ?? null;
/** The notice that the clip has a new secret link, the old one stopped; null: none. */
const linkRenewedNotice = () =>
  body().queryByText(MESSAGES.en.clip.notice.linkRenewed, { selector: "p" });

/** The clip opened by its passphrase and by its secret link alike. */
const openedBothWays = () => ({
  ...encryptedClip(),
  keySlots: [
    passphraseSlotOf(KEY_ID, CLIP_PASSPHRASE, KDF_ITERATIONS),
    linkSlotOf(KEY_ID, LINK_SECRET),
  ],
});

/**
 * Opens the clip at the link of `secret` in a new tab, which it doesn't open, a stale link: the
 * tab says so, or asks for the passphrase of a clip that has one.
 */
async function expectLinkOpensNothing(secret: string, shows: string) {
  newTab();
  const reader = openTab("my-clip", secret);
  await reader.findText(shows);
  expect(reader.queryText(/hello/)).toBeNull();
  newTab();
}

/** Opens the clip in this tab through its passphrase. */
async function openByPassphrase() {
  window.history.replaceState(null, "", "/clip#my-clip");
  const a = openTab();
  await a.unlock(CLIP_PASSPHRASE);
  await eventually(() => expect(a.text()).toBe("hello"));
  await untilJoinedAndCaughtUp();
  return a;
}

describe("ClipEditor changing the ways an encrypted clip opens", () => {
  it("adds a secret link beside the passphrase, keeping the clip's key, and gives its full link", async () => {
    world.clip = encryptedClip();
    await openByPassphrase();
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Turn on" }));
    await user.click(body().getByRole("button", { name: "Turn on" }));

    await eventually(() => expect(kinds()).toEqual(["passphrase", "link"]));
    expect(storedClip().keyId).toBe(KEY_ID);
    expect(world.rekeys).toEqual([]);
    // Every device that holds the key gives the full link, though opened by the passphrase.
    await eventually(() => expect(secretInAddressBar()).toMatch(/^[\w-]{22}$/));
    const secret = secretInAddressBar() ?? "";
    newTab();
    const reader = openTab("my-clip", secret);
    await eventually(() => expect(reader.text()).toBe("hello"));
  });

  it("changes the passphrase under a new key, keeping the files, so the old one opens nothing", async () => {
    const fileKey = new Uint8Array(32).fill(5);
    const file = {
      ...ATTACHED_FILE,
      wrappedKey: fakeWrapFileKey(contentKeyOf(KEY_ID), fileKey, KEY_ID),
    };
    world.clip = { ...encryptedClip(), files: [file] };
    const a = await openByPassphrase();
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Change" }));
    // No link to stop working: only the passphrase is said to.
    const hint = MESSAGES.en.clip.encryption.changePassphraseHint;
    expect(body().getByText(hint)).toBeInstanceOf(HTMLSpanElement);
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");

    await eventually(() => expect(storedClip().keyId).not.toBe(KEY_ID));
    const held = tabKeysHere().held("my-clip");
    expect(held?.keyId).toBe(storedClip().keyId);
    expect(storedClip().keySlots).toEqual([
      expect.objectContaining({
        kind: "passphrase",
        salt: expect.not.stringMatching(PASSPHRASE_SALT),
      }),
    ]);
    // The file kept, its own key wrapped again under the new key: no upload again.
    const [kept] = storedClip().files;
    expect(kept?.id).toBe(file.id);
    expect(
      fakeUnwrapFileKey(held?.key ?? ({} as CryptoKey), kept?.wrappedKey ?? "", held?.keyId ?? ""),
    ).toEqual(fileKey);
    expect(a.text()).toBe("hello");
    // No link made anew: none said to stop working.
    expect(linkRenewedNotice()).toBeNull();

    newTab();
    const other = openTab();
    await other.unlock(CLIP_PASSPHRASE);
    await other.findText(/wrong passphrase/i);
    await other.unlock("a new passphrase");
    await eventually(() => expect(other.text()).toBe("hello"));
  });

  it("gives a tab that opened the clip by its passphrase the clip's secret link, sealed beside it", async () => {
    world.clip = openedBothWays();
    await openByPassphrase();
    await eventually(() => expect(secretInAddressBar()).toBe(LINK_SECRET));
    // The header's button names both ways it opens.
    body().getByRole("button", { name: "Encryption: Passphrase · Secret link" });
  });

  it("removes the passphrase under a new key, the clip opened by a secret link of a new secret alone", async () => {
    world.clip = openedBothWays();
    await openByPassphrase();
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Remove" }));
    await user.click(body().getByRole("button", { name: "Remove" }));

    await eventually(() => expect(kinds()).toEqual(["link"]));
    expect(storedClip().keyId).not.toBe(KEY_ID);
    // This tab opens the new key through the new link's slot, which it gives from now on.
    await eventually(() => expect(secretInAddressBar()).toMatch(/^[\w-]{22}$/));
    const secret = secretInAddressBar() ?? "";
    expect(secret).not.toBe(LINK_SECRET);
    expect(tabKeysHere().held("my-clip")?.opener).toMatchObject({ kind: "link", secret });
    expect(linkRenewedNotice()).toBeInstanceOf(HTMLElement);
    await expectLinkOpensNothing(LINK_SECRET, MESSAGES.en.clip.linkKey.wrong.title);
    const reader = openTab("my-clip", secret);
    await eventually(() => expect(reader.text()).toBe("hello"));
  });

  it("loads again, unlocked, a load read after its own key change landed though sent before it", async () => {
    world.clip = encryptedClip();
    const a = await openByPassphrase();
    // A load on its way, proving the old key, read by the server once the new key committed.
    const read = holdAt("getReadGate");
    const loads = world.gets;
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(world.gets).toBe(loads + 1));
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Change" }));
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");
    await eventually(() => expect(storedClip().keyId).not.toBe(KEY_ID));
    await eventually(() => expect(tabKeysHere().held("my-clip")?.keyId).toBe(storedClip().keyId));
    a.type("hello, typed under the new key");
    // Whether the page showed it locked at any moment, however short.
    let shownLocked = false;
    const screens = new MutationObserver((records) => {
      const added = records.flatMap((record) => [...record.addedNodes]);
      if (added.some((node) => /this clip is encrypted/i.test(node.textContent ?? ""))) {
        shownLocked = true;
      }
    });
    screens.observe(document.body, { childList: true, subtree: true });
    onTestFinished(() => screens.disconnect());
    await read();

    // Its locked form names the key the tab proves by then: loaded again, nothing offered.
    await eventually(() => expect(serverContent()).toBe("enc:hello, typed under the new key"));
    await flushPending();
    expect(a.text()).toBe("hello, typed under the new key");
    expect(a.queryText(/this clip is encrypted/i)).toBeNull();
    expect(body().queryByText(MESSAGES.en.clip.unsaved.encryptionChanged)).toBeNull();
    // Never locked meanwhile, which would have taken the editor away from under the caret.
    expect(shownLocked).toBe(false);
  });

  it("gives the secret link another device added a new secret, once loaded, when it changes the passphrase", async () => {
    world.clip = encryptedClip();
    await openByPassphrase();
    // Its creator turned a secret link on from another device: the same key, a slot more.
    world.clip = { ...openedBothWays(), version: storedClip().version + 1 };
    broadcast({ event: "changed", payload: {} });
    await eventually(async () =>
      expect((await opensWith()).getByRole("button", { name: "Revoke" })).toBeInstanceOf(
        HTMLButtonElement,
      ),
    );

    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Change" }));
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");
    await eventually(() => expect(storedClip().keyId).not.toBe(KEY_ID));
    expect(kinds()).toEqual(["passphrase", "link"]);
    // The link shared before opens nothing; this tab gives the new one.
    await eventually(() => expect(secretInAddressBar()).toMatch(/^[\w-]{22}$/));
    const secret = secretInAddressBar() ?? "";
    expect(secret).not.toBe(LINK_SECRET);
    await expectLinkOpensNothing(LINK_SECRET, MESSAGES.en.clip.locked.title);
    const reader = openTab("my-clip", secret);
    await eventually(() => expect(reader.text()).toBe("hello"));
  });

  it("decides the change of passphrase again from the clip's slots once another device added a link", async () => {
    world.clip = encryptedClip();
    await openByPassphrase();
    // Its creator turned a secret link on from another device, unannounced: a slot more.
    world.clip = { ...openedBothWays(), version: storedClip().version + 1 };
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Change" }));
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");

    await eventually(() => expect(storedClip().keyId).not.toBe(KEY_ID));
    // Refused as decided from other slots, then planned again from them and sent anew.
    const passphraseOnly = encryptedClip().keySlots.map((slot) => slot.slotId);
    const both = openedBothWays().keySlots.map((slot) => slot.slotId);
    expect(world.rekeys.map((r) => r.expectSlotIds)).toEqual([passphraseOnly, both]);
    expect(kinds()).toEqual(["passphrase", "link"]);
    // Said of the plan sent last, which made the link anew; the first made none.
    await eventually(() => expect(linkRenewedNotice()).toBeInstanceOf(HTMLElement));
    await expectLinkOpensNothing(LINK_SECRET, MESSAGES.en.clip.locked.title);
  });

  it("gives up the change of passphrase once the clip's slots changed at every try, saying so", async () => {
    world.clip = encryptedClip();
    const a = await openByPassphrase();
    world.slotsChangedRekeys = MAX_MERGE_ATTEMPTS;
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Change" }));
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");

    await a.findText(MESSAGES.en.api.refusals.slotsChanged);
    expect(world.rekeys).toHaveLength(MAX_MERGE_ATTEMPTS);
    expect(storedClip().keyId).toBe(KEY_ID);
    expect(tabKeysHere().held("my-clip")?.keyId).toBe(KEY_ID);
    expect(a.text()).toBe("hello");
  });

  it("revokes the secret link opened by it, asking the passphrase it keeps, a wrong one changing nothing", async () => {
    world.clip = openedBothWays();
    window.history.replaceState(null, "", `/clip#my-clip.k1${LINK_SECRET}`);
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Revoke" }));
    await user.type(body().getByLabelText("Passphrase"), "not it{Enter}");
    await a.findText(/wrong passphrase/i);
    expect(world.rekeys).toEqual([]);

    await user.clear(body().getByLabelText("Passphrase"));
    await user.type(body().getByLabelText("Passphrase"), `${CLIP_PASSPHRASE}{Enter}`);
    await eventually(() => expect(kinds()).toEqual(["passphrase"]));
    // The passphrase's slot kept, its salt too, so a device that kept its key still opens it.
    expect(storedClip().keySlots[0]?.salt).toBe(PASSPHRASE_SALT);
    await eventually(() => expect(secretInAddressBar()).toBeNull());
    expect(a.text()).toBe("hello");
    newTab();
    // The revoked link opens nothing: its reader is asked the passphrase.
    const reader = openTab("my-clip", LINK_SECRET);
    await reader.findText(/this clip is encrypted/i);
    expect(reader.text).toThrow(/Unable to find an accessible element with the role "textbox"/);
  });

  it("asks the passphrase to revoke the link from a tab its remembered key opened", async () => {
    world.clip = openedBothWays();
    window.history.replaceState(null, "", "/clip#my-clip");
    const first = openTab();
    const user = setupUser();
    await user.click(await eventually(() => body().getByRole("switch", { name: /remember/i })));
    await first.unlock(CLIP_PASSPHRASE);
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    first.close();
    newTab();
    // Opened by the slot key this device keeps, which opens the slot but can't seal into it.
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await user.click((await opensWith()).getByRole("button", { name: "Revoke" }));

    await user.type(body().getByLabelText("Passphrase"), `${CLIP_PASSPHRASE}{Enter}`);
    await eventually(() => expect(kinds()).toEqual(["passphrase"]));
    expect(storedClip().keySlots[0]?.salt).toBe(PASSPHRASE_SALT);
  });

  it("revokes the secret link without asking the passphrase it was opened by", async () => {
    world.clip = openedBothWays();
    await openByPassphrase();
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Revoke" }));
    expect(body().queryByLabelText("Passphrase")).toBeNull();
    await user.click(body().getByRole("button", { name: "Revoke" }));

    await eventually(() => expect(kinds()).toEqual(["passphrase"]));
    expect(world.derivedWith).toEqual([KDF_ITERATIONS]);
  });

  it("sets a passphrase on a clip its secret link alone opened, keeping its key", async () => {
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Set" }));
    await user.type(body().getByLabelText("Passphrase"), "a passphrase too{Enter}");

    await eventually(() => expect(kinds()).toEqual(["link", "passphrase"]));
    expect(storedClip().keyId).toBe(KEY_ID);
    newTab();
    const other = openTab();
    await other.unlock("a passphrase too");
    await eventually(() => expect(other.text()).toBe("hello"));
  });

  it("offers to remove neither the passphrase nor the link while it is the clip's one way to open", async () => {
    world.clip = encryptedClip();
    await openByPassphrase();
    expect((await opensWith()).queryByRole("button", { name: "Remove" })).toBeNull();
    expect((await opensWith()).queryByRole("button", { name: "Revoke" })).toBeNull();
  });

  it("offers no revoking of the secret link that alone opens the clip", async () => {
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    expect((await opensWith()).queryByRole("button", { name: "Revoke" })).toBeNull();
    expect((await opensWith()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Set"]);
  });

  it("changes the passphrase from a tab its link opened, the tab holding it by the new link", async () => {
    world.clip = openedBothWays();
    window.history.replaceState(null, "", `/clip#my-clip.k1${LINK_SECRET}`);
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Change" }));
    // Said before it runs: the link shared before stops working too.
    const hint = MESSAGES.en.clip.encryption.changePassphraseHintWithLink;
    expect(body().getByText(hint)).toBeInstanceOf(HTMLSpanElement);
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");

    await eventually(() => expect(storedClip().keyId).not.toBe(KEY_ID));
    expect(kinds()).toEqual(["passphrase", "link"]);
    // Held by the new link, of a new secret, which the address bar carries from now on.
    await eventually(() => expect(secretInAddressBar()).not.toBe(LINK_SECRET));
    const secret = secretInAddressBar() ?? "";
    expect(secret).toMatch(/^[\w-]{22}$/);
    expect(tabKeysHere().held("my-clip")?.opener).toMatchObject({ kind: "link", secret });
    // Said after it ran too, with the new link in the address bar to copy.
    expect(linkRenewedNotice()).toBeInstanceOf(HTMLElement);
  });

  it("keeps the passphrase form and the clip's key when the server refuses the change", async () => {
    world.clip = encryptedClip();
    const a = await openByPassphrase();
    world.failSave = 403;
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Change" }));
    await user.type(body().getByLabelText("Passphrase"), "a new passphrase{Enter}");

    await eventually(() => expect(world.rekeys).toHaveLength(1));
    expect(storedClip().keyId).toBe(KEY_ID);
    expect(passphraseField().value).toBe("a new passphrase");
    expect(tabKeysHere().held("my-clip")?.keyId).toBe(KEY_ID);
    expect(a.text()).toBe("hello");
  });

  it("keeps the revoke form when the server refuses it, the link still opening the clip", async () => {
    world.clip = openedBothWays();
    window.history.replaceState(null, "", `/clip#my-clip.k1${LINK_SECRET}`);
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    world.failSave = 403;
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Revoke" }));
    await user.type(body().getByLabelText("Passphrase"), `${CLIP_PASSPHRASE}{Enter}`);

    await eventually(() => expect(world.rekeys).toHaveLength(1));
    expect(kinds()).toEqual(["passphrase", "link"]);
    expect(passphraseField().value).toBe(CLIP_PASSPHRASE);
    expect(secretInAddressBar()).toBe(LINK_SECRET);
  });

  it("adds no link once another device gave the clip another key, loading it locked", async () => {
    world.clip = encryptedClip();
    const a = await openByPassphrase();
    // Another device changed the passphrase, unannounced: this tab holds the old key.
    const otherKey = "otherkeyidother0";
    world.clip = {
      ...storedClip(),
      keyId: otherKey,
      keySlots: [passphraseSlotOf(otherKey, "another passphrase", KDF_ITERATIONS)],
      version: storedClip().version + 1,
    };
    const user = setupUser();
    await user.click((await opensWith()).getByRole("button", { name: "Turn on" }));
    await user.click(body().getByRole("button", { name: "Turn on" }));

    await a.findText(/clip encryption changed on another device/i);
    await a.findText(/this clip is encrypted/i);
    expect(kinds()).toEqual(["passphrase"]);
    expect(storedClip().keyId).toBe(otherKey);
  });
});
