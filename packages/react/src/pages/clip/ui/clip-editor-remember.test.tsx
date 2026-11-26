// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { REMEMBERED_KEY_DAYS } from "#/shared/config";
import { ClipEditor } from "./clip-editor";
import {
  broadcast,
  editorField,
  editorText,
  eventually,
  openTab,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { handOverKey, newTab } from "../test/fake-crypto";
import { clipFixture, world, encryptedClip, storedClip } from "../test/fake-world";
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
    const unlocked = tab.queryText(/^Encrypted$/) !== null;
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
const rememberSwitch = () => body().getByRole<HTMLInputElement>("switch", { name: REMEMBER });

describe("ClipEditor remembering an encrypted clip's key", () => {
  it("opens the clip after a reload without its passphrase, when asked to remember it", async () => {
    world.clip = encryptedClip();
    const first = await unlock({ remember: true });
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    const stored = world.storedKeys.get("my-clip");
    expect(stored?.salt).toBe("saltsaltsaltsalt");
    expect(stored?.until).toBe(Date.now() + REMEMBERED_KEY_DAYS * DAY_MS);
    expect(rememberSwitch().checked).toBe(true);
    first.unmount();

    const tab = await reopen();
    await eventually(() => expect(tab.text()).toBe("hello"));
    expect(rememberSwitch().checked).toBe(true);
    expect(world.derivedWith).toHaveLength(1);
  });

  it("keeps nothing unless asked", async () => {
    world.clip = encryptedClip();
    const first = await unlock({ remember: false });
    expect(rememberSwitch().checked).toBe(false);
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

  it("asks for the new passphrase after the clip was re-encrypted, never using the old key", async () => {
    world.clip = encryptedClip();
    (await unlock({ remember: true })).unmount();
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    keptAMinuteAgo("my-clip");
    world.clip = { ...encryptedClip("salt2salt2salt22"), version: 2 }; // re-keyed elsewhere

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
    const newer = {
      key: {} as CryptoKey,
      salt: "salt2salt2salt22",
      createdAt: CREATED_AT,
      keptAt: Date.now(),
      until: Date.now() + DAY_MS,
    };
    world.storedKeys.set("my-clip", newer);
    world.clip = { ...encryptedClip("salt2salt2salt22"), version: 2 }; // re-keyed elsewhere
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
    const kept = () => ({
      key: {} as CryptoKey,
      salt: "saltsaltsaltsalt",
      createdAt: CREATED_AT,
      keptAt: 0,
      until: Date.now() + DAY_MS,
    });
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
    const newer = {
      key: {} as CryptoKey,
      salt: "saltsaltsaltsalt",
      createdAt: CREATED_AT,
      keptAt: Date.now(),
      until: Date.now() + DAY_MS,
    };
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
    expect(rememberSwitch().checked).toBe(true);
  });

  it("shows in every tab whether the key is kept", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const a = openTab();
    const b = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(b.text()).toBe("hello"));
    const switches = () => body().getAllByRole<HTMLInputElement>("switch", { name: REMEMBER });

    fireEvent.click(switches()[0] as HTMLElement);
    await eventually(() => expect(switches().map((s) => s.checked)).toEqual([true, true]));
    fireEvent.click(switches()[1] as HTMLElement);
    await eventually(() => expect(switches().map((s) => s.checked)).toEqual([false, false]));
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

  it("remembers and forgets the key from the clip's panel", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const tab = openTab();
    await eventually(() => expect(tab.text()).toBe("hello"));

    fireEvent.click(rememberSwitch());
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
    expect(rememberSwitch().checked).toBe(true);

    fireEvent.click(rememberSwitch());
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(false));
    expect(rememberSwitch().checked).toBe(false);
  });

  it("says so, and stays off, when the browser refuses to keep the key", async () => {
    world.clip = encryptedClip();
    world.keyStoreFails = true;
    await unlock({ remember: true });

    await eventually(() => body().getByText(/couldn't remember the passphrase/i));
    expect(rememberSwitch().checked).toBe(false);
  });

  it("says so, and stays on, when the browser refuses to forget the key", async () => {
    world.clip = encryptedClip();
    await unlock({ remember: true });
    await eventually(() => expect(rememberSwitch().checked).toBe(true));
    world.keyStoreFails = true;

    fireEvent.click(rememberSwitch());
    await eventually(() => body().getByText(/couldn't forget the passphrase/i));
    expect(rememberSwitch().checked).toBe(true);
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

  it("offers no switch on the passphrase screen of a clip that ended", async () => {
    world.clip = encryptedClip();
    const tab = await reopen();
    expect(body().queryByRole("switch", { name: REMEMBER })).not.toBeNull();
    broadcast({ event: "deleted", payload: {} });

    await eventually(() => expect(body().queryByRole("switch", { name: REMEMBER })).toBeNull());
    expect(tab.queryText(/enter the passphrase/i)).not.toBeNull();
  });

  it("keeps no key once the clip ended while it was being kept", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const tab = openTab();
    await eventually(() => expect(tab.text()).toBe("hello"));
    const release = holdAt("keyStoreGate");

    fireEvent.click(rememberSwitch());
    await eventually(() => expect(world.keyStoresBegun).toBe(1));
    broadcast({ event: "deleted", payload: {} });
    await tab.findText(/deleted/i);
    await release();

    await flushPending();
    expect(world.storedKeys.size).toBe(0);
  });
});
