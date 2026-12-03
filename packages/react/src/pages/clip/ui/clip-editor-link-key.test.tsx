// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { fireEvent, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import {
  eventually,
  openTab,
  setupClipEditorTests,
  setupUser,
  type Tab,
  openPanelRows,
} from "../test/clip-editor-tabs";
import { linkClip } from "../test/fake-crypto";
import { LINK_SECRET, storedClip, world } from "../test/fake-world";

setupClipEditorTests();

/** A secret as a link writes one, but not the one the clip's key was made from. */
const OTHER_SECRET = "zzzzzzzzzzzzzzzzzzzzzz";
const LINK_KEY = MESSAGES.en.clip.linkKey;
const REMEMBER = /remember on this device/i;
const body = () => within(document.body);

/** The clip under the link's key, burn-after-read, made by someone else: sealed to this reader. */
const sealedLinkClip = () => ({ ...linkClip(), burnAfterRead: true, isOwner: false });

describe("ClipEditor on a clip under a secret link's key", () => {
  it("opens it with the key its link carries, asking no passphrase and keeping no key unasked", async () => {
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(body().queryByLabelText("Passphrase")).toBeNull();
    // The link's slot key may be kept on this device, as a passphrase's may.
    openPanelRows("Devices");
    expect(body().getByRole<HTMLInputElement>("switch", { name: REMEMBER }).checked).toBe(false);
    expect(world.storedKeys.size).toBe(0);
  });

  it.each([
    ["no key", null, LINK_KEY.missing.title],
    ["another key", OTHER_SECRET, LINK_KEY.wrong.title],
  ])(
    "at a link carrying %s, says why it can't open, asking no passphrase and saving nothing",
    async (_case, secret, title) => {
      world.clip = linkClip();
      const a = openTab("my-clip", secret);
      await a.findText(title);
      expect(body().queryByLabelText("Passphrase")).toBeNull();
      expect(body().queryByRole("textbox", { name: "Clip content" })).toBeNull();
      expect(world.saves).toBe(0);
    },
  );

  it("opens it once the address bar gives the page its key", async () => {
    world.clip = linkClip();
    const a = openTab();
    await a.findText(LINK_KEY.missing.title);
    a.followLink(LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
  });

  it("opens it on another page of the tab whose link names it alone, as the tab holds its key", async () => {
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    a.close();
    const b = openTab();
    await eventually(() => expect(b.text()).toBe("hello"));
  });

  it("offers a sealed one's reveal with no passphrase, its key checked, and shows it under that key", async () => {
    world.clip = sealedLinkClip();
    const a = openTab("my-clip", LINK_SECRET);
    const reveal = await eventually(() => body().getByRole("button", { name: /reveal/i }));
    expect(body().queryByLabelText("Passphrase")).toBeNull();
    expect(a.queryText(/passphrase/i)).toBeNull();
    fireEvent.click(reveal);
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(world.opens).toBe(1);
  });

  it("burns nothing under a key changed since, and says its link no longer opens it", async () => {
    world.clip = sealedLinkClip();
    const a = openTab("my-clip", LINK_SECRET);
    const reveal = await eventually(() => body().getByRole("button", { name: /reveal/i }));
    // Its creator encrypted it again, under a new secret link.
    world.clip = {
      ...linkClip(OTHER_SECRET, "keyid2keyid2key2"),
      burnAfterRead: true,
      isOwner: false,
    };
    fireEvent.click(reveal);

    await a.findText(MESSAGES.en.clip.sealed.keyChanged);
    await a.findText(LINK_KEY.wrong.title);
    expect(world.clip?.keyId).toBe("keyid2keyid2key2");
    expect(a.queryText(/passphrase/i)).toBeNull();
    expect(body().queryByLabelText("Passphrase")).toBeNull();
    expect(body().queryByRole("button", { name: /reveal/i })).toBeNull();
  });

  it.each([
    ["no key", null, LINK_KEY.missing.title],
    ["another key", OTHER_SECRET, LINK_KEY.wrong.title],
  ])(
    "offers no reveal of a sealed one at a link carrying %s, which can't open it",
    async (_case, secret, title) => {
      world.clip = sealedLinkClip();
      const a = openTab("my-clip", secret);
      await a.findText(title);
      expect(body().queryByRole("button", { name: /reveal/i })).toBeNull();
      expect(body().queryByLabelText("Passphrase")).toBeNull();
      expect(world.opens).toBe(0);
    },
  );

  it("offers a sealed one's reveal once the address bar gives the page its key", async () => {
    world.clip = sealedLinkClip();
    const a = openTab();
    await a.findText(LINK_KEY.missing.title);
    a.followLink(LINK_SECRET);
    await eventually(() => body().getByRole("button", { name: /reveal/i }));
    expect(world.opens).toBe(0);
  });

  it("shows the clip ended at a link with a key to a name that holds no clip", async () => {
    world.clip = null;
    const a = openTab("my-clip", LINK_SECRET);
    await a.findText(MESSAGES.en.clip.ended.linkGone);
    expect(body().queryByRole("textbox", { name: "Clip content" })).toBeNull();
    body().getByRole("link", { name: MESSAGES.en.clip.screens.createNew });
    expect(world.saves).toBe(0);
  });
});

describe("ClipEditor turning a secret link on", () => {
  const LINKED = /^#my-clip\.k1[\w-]{22}$/;
  /** The secret the address bar's link carries after the name. */
  const secretInAddressBar = () => window.location.hash.slice("#my-clip.k1".length);

  /** What `tab`'s Copy link button copies. */
  async function copiedLink(tab: Tab) {
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    const [copy] = tab.shareButtons().filter((button) => button.textContent === "Copy link");
    if (!copy) throw new Error("No Copy link button");
    await setupUser().click(copy);
    return writeText.mock.calls.at(-1)?.[0];
  }

  it("saves the clip under a link's key, sending no secret, and puts the secret in its link", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(LINKED));
    const secret = secretInAddressBar();
    const clip = storedClip();
    expect(clip.encrypted).toBe(true);
    // Opened by the link's slot alone, its text sealed under the clip's new key.
    expect(clip.keySlots.map((slot) => slot.kind)).toEqual(["link"]);
    expect(clip.content).toMatch(/^enc#\d+:hello$/);
    expect(JSON.stringify([world.bodies, world.rekeys])).not.toContain(secret);
    expect(await copiedLink(a)).toBe(`http://localhost:3000/clip#my-clip.k1${secret}`);
  });

  it("makes a clip not created yet under the link's key", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(LINKED));
    a.type("first words");
    await eventually(() => expect(world.clip?.keySlots.map((slot) => slot.kind)).toEqual(["link"]));
    expect(storedClip().content).toMatch(/^enc#\d+:first words$/);
  });

  it("creates a clip not made yet under the link's key, empty, for a file", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(LINKED));
    a.paste(new File(["x"], "notes.txt", { type: "text/plain" }));
    await eventually(() => expect(world.clip?.keySlots.map((slot) => slot.kind)).toEqual(["link"]));
    expect(world.bodies.at(0)).toMatchObject({
      createOnly: true,
      encrypted: true,
      keySlots: [expect.objectContaining({ kind: "link" })],
    });
  });

  it("opens a clip not created yet on another page of the tab at its full link, as a language switch does", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(LINKED));
    const secret = secretInAddressBar();
    a.close();
    const b = openTab("my-clip", secret);
    await b.findText(/not saved yet/i);
    b.type("first words");
    await eventually(() => expect(world.clip?.keySlots.map((slot) => slot.kind)).toEqual(["link"]));
    // Under the key the tab made with the link's secret: what the other page encrypted.
    expect(storedClip().content).toMatch(/^enc#\d+:first words$/);
  });

  it("gives another page of the tab the full link, as the tab holds the secret", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(LINKED));
    const secret = secretInAddressBar();
    a.close();
    window.history.replaceState(null, "", "/clip#my-clip");
    const b = openTab();
    await eventually(() => expect(b.text()).toBe("hello"));
    expect(await copiedLink(b)).toBe(`http://localhost:3000/clip#my-clip.k1${secret}`);
    expect(window.location.hash).toBe(`#my-clip.k1${secret}`);
  });

  it("stops warning that the short name is easy to guess once a secret link is on", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    world.clip = null;
    const a = openTab();
    await a.findText(/short names are easy to guess/i);
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(LINKED));
    expect(a.queryText(/short names are easy to guess/i)).toBeNull();
  });

  it("takes the secret out of the link once encryption is turned off", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(LINKED));
    await a.turnEncryptionOff();
    await eventually(() => expect(window.location.hash).toBe("#my-clip"));
    expect(storedClip()).toMatchObject({ encrypted: false, keySlots: [], content: "hello" });
  });

  it("leaves another clip's link in the address bar alone", async () => {
    window.history.replaceState(null, "", "/clip#another-clip");
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(window.location.hash).toBe("#another-clip");
  });

  it("saves a copy as a new clip under the same key, opening it at a link with the secret", async () => {
    window.history.replaceState(null, "", `/clip#my-clip.k1${LINK_SECRET}`);
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null; // expired
    a.type(", unsaved");
    await a.findText(/expired or was deleted/i);
    fireEvent.click(within(document.body).getByRole("button", { name: "Save as a new clip" }));
    await eventually(() => expect(world.saves).toBe(1));
    const copy = world.slugs.at(-1) ?? "";
    // A key of its own, opened by the same link's secret.
    expect(world.bodies.at(-1)).toMatchObject({
      encrypted: true,
      keySlots: [expect.objectContaining({ kind: "link" })],
    });
    expect(world.bodies.at(-1)?.keyId).not.toBe(linkClip().keyId);
    expect(window.location.hash).toBe(`#${copy}.k1${LINK_SECRET}`);
  });
});
