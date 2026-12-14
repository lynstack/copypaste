// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { REMEMBERED_KEY_DAYS } from "#/shared/config";
import { MESSAGES } from "#/shared/i18n";
import { ClipEditor } from "./clip-editor";
import {
  broadcast,
  editorField,
  editorText,
  eventually,
  openTab,
  setupClipEditorTests,
  setupUser,
  openPanelRows,
} from "../test/clip-editor-tabs";
import { handOverKey, linkClip, newTab } from "../test/fake-crypto";
import { PASSPHRASE_SALT } from "../test/fake-keys";
import {
  clipFixture,
  encryptedClip,
  LINK_SECRET,
  newPassphraseFor,
  storedClip,
  world,
} from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { aMillisecondLater, flushPending } from "../test/waits";

setupClipEditorTests();

const DAY_MS = 24 * 60 * 60_000;
/** The fake clip's, which a key kept for it names. */
const CREATED_AT = clipFixture().createdAt;
const REMEMBER = /remember on this device/i;

/** Opens the clip locked and unlocks it, with the switch to remember the key set as asked. */
async function unlock({ remember }: { remember: boolean }) {
  const { container, unmount } = render(<ClipEditor slug="my-clip" />);
  const page = within(container);
  const user = setupUser();
  const input = await eventually(() => page.getByLabelText("Passphrase"));
  if (remember) await user.click(page.getByRole("switch", { name: REMEMBER }));
  await user.type(input, "s3cret{Enter}");
  await eventually(() => expect(page.queryByLabelText("Passphrase")).toBeNull());
  return { unmount };
}

/** A reload: a fresh editor, holding no key in memory. */
async function reopen() {
  newTab();
  const tab = openTab();
  await eventually(() => {
    const locked = tab.queryText(/enter the passphrase/i) !== null;
    // Unlocked, the header's encryption button says how it opens.
    const unlocked = body().queryByRole("button", { name: /^Encryption: (?!Off)/ }) !== null;
    expect(locked || unlocked).toBe(true);
  });
  return tab;
}

const body = () => within(document.body);

/** Dates the key kept for `slug` a minute back, before any load this test starts. */
function keptAMinuteAgo(slug: string) {
  const stored = world.storedKeys.get(slug);
  if (stored) world.storedKeys.set(slug, { ...stored, keptAt: stored.keptAt - 60_000 });
}
/** A passphrase slot's key, salted `salt`, kept on this device at `keptAt` for the clip. */
const keptSlot = (salt: string, keptAt: number) => ({
  slot: { kind: "passphrase" as const, salt, unwrap: {} as CryptoKey },
  createdAt: CREATED_AT,
  keptAt,
  until: Date.now() + DAY_MS,
});

/** A new passphrase the clip's creator chose on another device, in a slot of its own. */
const NEW_PASSPHRASE = newPassphraseFor("keyid2keyid2key2", "a new passphrase");

/** The switch, in the clip's encryption, opened first. */
const rememberSwitch = async () => {
  await openPanelRows("Encryption");
  return body().getByRole<HTMLInputElement>("switch", { name: REMEMBER });
};

describe("ClipEditor remembering an encrypted clip's key", () => {
  it("opens the clip after a reload without its passphrase, when asked to remember it", async () => {
    world.clip = encryptedClip();
    const first = await unlock({ remember: true });
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    const stored = world.storedKeys.get("my-clip");
    // The key of the slot it was opened through, which opens nothing else.
    expect(stored?.slot).toMatchObject({ kind: "passphrase", salt: PASSPHRASE_SALT });
    // Kept from when the unlock took it, after the load proving the key.
    expect(stored?.until).toBe((stored?.keptAt ?? 0) + REMEMBERED_KEY_DAYS * DAY_MS);
    expect(stored?.keptAt).toBeLessThanOrEqual(Date.now());
    expect((await rememberSwitch()).checked).toBe(true);
    first.unmount();

    const tab = await reopen();
    await eventually(() => expect(tab.text()).toBe("hello"));
    expect((await rememberSwitch()).checked).toBe(true);
    expect(world.derivedWith).toHaveLength(1);
  });

  it("asks for the passphrase when the load proving the key kept here fails, then opens", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    newTab();
    // Its first load returns the clip locked: the tab proves no key yet.
    const firstLoad = holdAt("getGate");
    const gets = world.gets;
    const tab = openTab();
    await eventually(() => expect(world.gets).toBe(gets + 1));
    world.failGet = 503;
    await firstLoad();
    // The load proving the key kept here failed: locked, not left loading.
    await tab.findText(/enter the passphrase/i);
    world.failGet = null;
    await tab.unlock("s3cret");
    await eventually(() => expect(tab.text()).toBe("hello"));
  });

  it("copies no clip opened by a remembered key, which can't seal a copy's slot, saying so", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    const tab = await reopen();
    await eventually(() => expect(tab.text()).toBe("hello"));
    world.clip = null; // expired
    tab.type("hello, unsaved");
    await tab.findText(/expired or was deleted/i);
    const saves = world.saveAttempts;

    fireEvent.click(body().getByRole("button", { name: "Save as a new clip" }));
    await tab.findText(MESSAGES.en.clip.notice.copyNeedsUnlock);
    expect(world.saveAttempts).toBe(saves);
    expect(tab.text()).toBe("hello, unsaved");
  });

  it("opens a secret link's clip after a reload at its link without the secret, once remembered", async () => {
    world.clip = linkClip();
    const first = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(first.text()).toBe("hello"));
    await setupUser().click(await rememberSwitch());
    await eventually(() => expect(world.storedKeys.get("my-clip")?.slot.kind).toBe("link"));
    first.close();

    newTab();
    const tab = openTab();
    await eventually(() => expect(tab.text()).toBe("hello"));
    expect((await rememberSwitch()).checked).toBe(true);
  });

  it("keeps nothing unless asked", async () => {
    world.clip = encryptedClip();
    const first = await unlock({ remember: false });
    expect((await rememberSwitch()).checked).toBe(false);
    first.unmount();

    expect(world.storedKeys.size).toBe(0);
    const tab = await reopen();
    expect(tab.queryText(/enter the passphrase/i)).not.toBeNull();
  });

  it("asks for the passphrase once the kept key ran out", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    vi.setSystemTime(Date.now() + REMEMBERED_KEY_DAYS * DAY_MS);

    const tab = await reopen();
    expect(tab.queryText(/enter the passphrase/i)).not.toBeNull();
  });

  it("opens the clip after a reload once it has a new key that kept its passphrase", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    keptAMinuteAgo("my-clip");
    // Another link revoked elsewhere: a new key, the passphrase's slot wrapped again under it.
    world.clip = { ...encryptedClip("keyid2keyid2key2"), version: 2 };

    const tab = await reopen();
    await eventually(() => expect(tab.text()).toBe("hello"));
    expect(world.storedKeys.has("my-clip")).toBe(true);
    expect(world.derivedWith).toHaveLength(1);
  });

  it("asks for the new passphrase after the clip was re-encrypted, never using the old key", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    keptAMinuteAgo("my-clip");
    // Its passphrase changed elsewhere: a new key, in a slot of a salt of its own.
    world.clip = { ...encryptedClip("keyid2keyid2key2"), ...NEW_PASSPHRASE, version: 2 };

    const tab = await reopen();
    expect(tab.queryText(/enter the passphrase/i)).not.toBeNull();
    expect(tab.text).toThrow(/Unable to find an accessible element with the role "textbox"/);
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
  });

  it("forgets only the key it kept, never a newer one another tab kept since", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    const tab = await reopen();
    await eventually(() => expect(tab.text()).toBe("hello"));
    const newer = keptSlot(NEW_PASSPHRASE.keySlots[0]?.salt ?? "", Date.now());
    world.storedKeys.set("my-clip", newer);
    // Its passphrase changed elsewhere, which another tab then kept.
    world.clip = { ...encryptedClip("keyid2keyid2key2"), ...NEW_PASSPHRASE, version: 2 };
    broadcast({ event: "changed", payload: {} });

    await tab.findText(/enter the passphrase/i);
    expect(world.storedKeys.get("my-clip")).toBe(newer);
  });

  it("opens a burn-after-read clip it reveals with the kept key, then forgets the key", async () => {
    world.clip = { ...encryptedClip(), isOwner: false };
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    world.clip = { ...storedClip(), burnAfterRead: true }; // turned on by its creator

    const view = render(<ClipEditor slug="my-clip" />);
    fireEvent.click(await within(view.container).findByRole("button", { name: /reveal/i }));
    await eventually(() => expect(editorText(editorField(view.container))).toBe("hello"));
    expect(body().queryByLabelText("Passphrase")).toBeNull();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
  });

  it("drops a kept key when the name holds a plain clip, or none", async () => {
    const kept = () => keptSlot(PASSPHRASE_SALT, 0);
    world.storedKeys.set("my-clip", kept());
    const plain = openTab();
    await eventually(() => expect(plain.text()).toBe("hello"));
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
    plain.close();

    world.storedKeys.set("my-clip", kept());
    world.clip = null;
    const empty = openTab();
    await empty.findText(/not saved yet/i);
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
  });

  it.each([
    ["a plain clip", true],
    ["no clip", false],
  ])("spares a key another tab kept while its load of %s was on its way", async (_, exists) => {
    if (!exists) world.clip = null;
    const answer = holdAt("getGate");
    const tab = openTab();
    await eventually(() => expect(world.gets).toBe(1));
    await aMillisecondLater(); // kept after the load was asked for
    const newer = keptSlot(PASSPHRASE_SALT, Date.now());
    world.storedKeys.set("my-clip", newer);
    await answer();

    if (exists) await eventually(() => expect(tab.text()).toBe("hello"));
    else await tab.findText(/not saved yet/i);
    await flushPending();
    expect(world.storedKeys.get("my-clip")).toBe(newer);
  });

  it("names the clip a key is kept for, dropped once a later load finds the name empty", async () => {
    world.clip = encryptedClip();
    await unlock({ remember: true });
    await eventually(() => expect(world.storedKeys.get("my-clip")?.createdAt).toBe(CREATED_AT));
    keptAMinuteAgo("my-clip");

    world.clip = null;
    const tab = openTab();
    await tab.findText(/not saved yet/i);
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
  });

  it("keeps a key kept before the clip's first save when another tab finds no clip", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.encrypt("s3cret");
    fireEvent.click(await eventually(rememberSwitch));
    await eventually(() => expect(world.storedKeys.get("my-clip")?.createdAt).toBeNull());
    await aMillisecondLater(); // the next load is asked for after the key was kept
    // Shown again, as a language switch mounts the page again.
    a.close();

    const b = openTab();
    await b.findText(/not saved yet/i);
    await flushPending();
    expect(world.storedKeys.has("my-clip")).toBe(true);
    expect((await rememberSwitch()).checked).toBe(true);
  });

  it("shows in every tab whether the key is kept", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const a = openTab();
    const b = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(b.text()).toBe("hello"));
    const switches = async () => {
      await openPanelRows("Encryption");
      return body().getAllByRole<HTMLInputElement>("switch", { name: REMEMBER });
    };

    fireEvent.click((await switches())[0] as HTMLElement);
    await eventually(async () =>
      expect((await switches()).map((s) => s.checked)).toEqual([true, true]),
    );
    fireEvent.click((await switches())[1] as HTMLElement);
    await eventually(async () =>
      expect((await switches()).map((s) => s.checked)).toEqual([false, false]),
    );
    expect(world.storedKeys.size).toBe(0);
  });

  it("forgets the key when this tab's key changes, as when another device removes encryption", async () => {
    world.clip = encryptedClip();
    await unlock({ remember: true });
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    world.clip = clipFixture({ content: "hello", version: 2 });
    broadcast({ event: "changed", payload: {} });

    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
    expect(body().queryByRole("switch", { name: REMEMBER })).toBeNull();
  });

  it("remembers and forgets the key from the clip's encryption", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const tab = openTab();
    await eventually(() => expect(tab.text()).toBe("hello"));
    expect((await rememberSwitch()).checked).toBe(false);

    fireEvent.click(await rememberSwitch());
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    expect((await rememberSwitch()).checked).toBe(true);

    fireEvent.click(await rememberSwitch());
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
    expect((await rememberSwitch()).checked).toBe(false);
  });

  it("says so, and stays off, when the browser refuses to keep the key", async () => {
    world.clip = encryptedClip();
    world.keyStoreFails = true;
    await unlock({ remember: true });

    await eventually(() => body().getByText(/couldn't remember the key/i));
    expect((await rememberSwitch()).checked).toBe(false);
  });

  it("says so, and stays on, when the browser refuses to forget the key", async () => {
    world.clip = encryptedClip();
    await unlock({ remember: true });
    await eventually(async () => expect((await rememberSwitch()).checked).toBe(true));
    world.keyStoreFails = true;

    fireEvent.click(await rememberSwitch());
    await eventually(() => body().getByText(/couldn't forget the key/i));
    expect((await rememberSwitch()).checked).toBe(true);
  });

  it("forgets the key of a clip deleted here", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    const tab = await reopen();
    await eventually(() => expect(tab.text()).toBe("hello"));

    await tab.deleteClip();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
  });

  it("says a clip locked on that ended is gone, asking no passphrase and offering no switch", async () => {
    world.clip = encryptedClip();
    const tab = await reopen();
    expect(body().queryByRole("switch", { name: REMEMBER })).not.toBeNull();
    // Locked on its locked form, the page trusts no message: the load the hint asks for tells.
    world.clip = null;
    broadcast({ event: "deleted", payload: {} });

    await tab.findText(MESSAGES.en.clip.ended.deleted);
    expect(body().queryByRole("switch", { name: REMEMBER })).toBeNull();
    expect(tab.queryText(/enter the passphrase/i)).toBeNull();
  });

  it("keeps no key once the clip ended while it was being kept", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const tab = openTab();
    await eventually(() => expect(tab.text()).toBe("hello"));
    const release = holdAt("keyStoreGate");

    fireEvent.click(await rememberSwitch());
    await eventually(() => expect(world.keyStoresBegun).toBe(1));
    broadcast({ event: "deleted", payload: {} });
    await tab.findText(/deleted/i);
    await release();

    await flushPending();
    expect(world.storedKeys.size).toBe(0);
  });

  it("keeps no key once the clip was re-encrypted elsewhere while it was being kept", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const tab = openTab();
    await eventually(() => expect(tab.text()).toBe("hello"));
    const release = holdAt("keyStoreGate");

    fireEvent.click(await rememberSwitch());
    await eventually(() => expect(world.keyStoresBegun).toBe(1));
    // Its passphrase changed elsewhere: a new key, in a slot of a salt of its own.
    world.clip = { ...encryptedClip("keyid2keyid2key2"), ...NEW_PASSPHRASE, version: 2 };
    broadcast({ event: "changed", payload: {} });
    await tab.findText(/enter the passphrase/i);
    await release();

    await flushPending();
    expect(world.storedKeys.size).toBe(0);
    expect(tab.queryText(/enter the passphrase/i)).not.toBeNull();
  });
});
