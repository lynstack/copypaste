// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClipEditor } from "./clip-editor";
import { broadcast, eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { handOverKey, heldKeyOf, tabKeysHere } from "../test/fake-crypto";
import { PASSPHRASE_SALT } from "../test/fake-keys";
import {
  CLIP_PASSPHRASE,
  clipFixture,
  encryptedClip,
  newPassphraseFor,
  storedClip,
  world,
} from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import {
  aMillisecondLater,
  flushPending,
  untilJoinedAndCaughtUp,
  untilSaveAttempted,
} from "../test/waits";

setupClipEditorTests();

/** Opens the encrypted clip and unlocks it, without asking to remember its key. */
async function openUnlocked() {
  const tab = openTab();
  await tab.unlock("s3cret");
  await eventually(() => expect(tab.text()).toBe("hello"));
  await untilJoinedAndCaughtUp();
  return tab;
}

/**
 * A key under `keyId` held in this tab from now, as another editor here would hold it, opened
 * through a passphrase slot of `passphrase`.
 */
const holdHere = (keyId: string, passphrase = CLIP_PASSPHRASE) =>
  tabKeysHere().hold("my-clip", {
    ...heldKeyOf(keyId, passphrase),
    createdAt: clipFixture().createdAt,
    keptAt: Date.now(),
  });

/** Leaves the clip and comes back in this tab, as a language switch remounts the page. */
async function leaveAndReturn(tab: { close: () => void }) {
  tab.close();
  // The clip's next load is asked for after the key was taken.
  await aMillisecondLater();
  return openTab();
}

describe("ClipEditor holding an encrypted clip's key for the tab", () => {
  it("opens the clip again in this tab without its passphrase, though not remembered", async () => {
    world.clip = encryptedClip();
    const back = await leaveAndReturn(await openUnlocked());

    await eventually(() => expect(back.text()).toBe("hello"));
    expect(back.queryText(/enter the passphrase/i)).toBeNull();
    expect(world.derivedWith).toHaveLength(1);
    expect(world.storedKeys.size).toBe(0);
  });

  it("holds the key the clip was encrypted with in this tab", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    const back = await leaveAndReturn(a);

    await eventually(() => expect(back.text()).toBe("hello"));
    expect(back.queryText(/enter the passphrase/i)).toBeNull();
  });

  it("asks for the new passphrase, forgetting the old key, once the clip was re-keyed while away", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    a.close();
    world.clip = {
      ...encryptedClip("keyid2keyid2key2"),
      ...newPassphraseFor("keyid2keyid2key2", "a new passphrase"),
      version: 2,
    };
    const back = await leaveAndReturn({ close: () => {} });

    await back.findText(/enter the passphrase/i);
    expect(tabKeysHere().held("my-clip")).toBeNull();
  });

  it("forgets the key once a load finds the clip plain", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    a.close();
    world.clip = clipFixture({ content: "hello", version: 2 });
    const back = await leaveAndReturn({ close: () => {} });

    await eventually(() => expect(back.text()).toBe("hello"));
    expect(tabKeysHere().held("my-clip")).toBeNull();
  });

  it("forgets the key when encryption is turned off elsewhere while the clip is open", async () => {
    world.clip = encryptedClip();
    await openUnlocked();
    world.clip = clipFixture({ content: "hello", version: 2 });
    broadcast({ event: "changed", payload: {} });

    await eventually(() => expect(tabKeysHere().held("my-clip")).toBeNull());
  });

  it("holds the new key once this tab re-keys the clip", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    await a.turnEncryptionOff();
    await eventually(() => expect(world.clip?.encrypted).toBe(false));
    // Forgotten once the page applies the server's response, sent after the server changed.
    await eventually(() => expect(tabKeysHere().held("my-clip")).toBeNull());
    await eventually(() => within(document.body).getByRole("button", { name: /^Encryption/ }));
    await a.encrypt("an0ther");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));

    await eventually(() => expect(tabKeysHere().held("my-clip")?.keyId).toBe(world.clip?.keyId));
  });

  it("forgets the key of a clip deleted here", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();

    await a.deleteClip();
    await eventually(() => expect(world.clip).toBeNull());
    expect(tabKeysHere().held("my-clip")).toBeNull();
  });

  it("forgets the key of a clip deleted elsewhere", async () => {
    world.clip = encryptedClip();
    await openUnlocked();
    broadcast({ event: "deleted", payload: {} });

    await eventually(() => expect(tabKeysHere().held("my-clip")).toBeNull());
  });

  it("opens a burn-after-read clip with the key it holds, then forgets it once burned", async () => {
    handOverKey();
    const sealed = { content: "enc:for one reader", burnAfterRead: true, isOwner: false };
    world.clip = { ...encryptedClip(), ...sealed };
    const view = render(<ClipEditor slug="my-clip" />);
    const page = within(view.container);
    fireEvent.click(await page.findByRole("button", { name: /reveal/i }));

    await page.findByText(/for one reader/);
    expect(page.queryByLabelText("Passphrase")).toBeNull();
    expect(tabKeysHere().held("my-clip")).toBeNull();
  });

  it("never unlocks with, nor forgets, a key held under another key id", async () => {
    world.clip = encryptedClip();
    const a = openTab();
    await a.findText(/enter the passphrase/i);
    // Its slot key opens no slot of this clip's key.
    holdHere("otherkeyidotherk", "another passphrase");
    world.clip = { ...encryptedClip(), version: 2 };
    broadcast({ event: "changed", payload: {} });
    await flushPending();

    expect(a.queryText(/enter the passphrase/i)).not.toBeNull();
    expect(tabKeysHere().held("my-clip")?.keyId).toBe("otherkeyidotherk");
  });

  it("forgets the key once a load finds no clip where the key's clip was made", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    a.close();
    world.clip = null;
    await leaveAndReturn({ close: () => {} });

    await eventually(() => expect(world.gets).toBeGreaterThan(1));
    await flushPending();
    expect(tabKeysHere().held("my-clip")).toBeNull();
  });

  it("keeps a key held after the load that found the clip under another key id was sent", async () => {
    world.clip = encryptedClip();
    const answer = holdAt("getGate");
    const a = openTab();
    await eventually(() => expect(world.gets).toBe(1));
    await flushPending();
    holdHere("newerkeyidnewerk", "another passphrase");
    await answer();

    await a.findText(/enter the passphrase/i);
    expect(tabKeysHere().held("my-clip")?.keyId).toBe("newerkeyidnewerk");
  });

  it("forgets the key held for a sealed clip deleted before it was revealed", async () => {
    handOverKey();
    world.clip = { ...encryptedClip(), burnAfterRead: true, isOwner: false };
    const view = render(<ClipEditor slug="my-clip" />);
    const reveal = await within(view.container).findByRole("button", { name: /reveal/i });
    world.clip = null; // deleted elsewhere
    fireEvent.click(reveal);

    await eventually(() => expect(tabKeysHere().held("my-clip")).toBeNull());
  });

  it("forgets the key held for a locked clip deleted elsewhere", async () => {
    world.clip = encryptedClip();
    const a = openTab();
    await a.findText(/enter the passphrase/i);
    holdHere("otherkeyidotherk");
    // Locked on its locked form, the page trusts no message: the load the hint asks for tells.
    world.clip = null;
    broadcast({ event: "deleted", payload: {} });

    await eventually(() => expect(tabKeysHere().held("my-clip")).toBeNull());
  });

  it("opens the clip under its new key held in this tab, once re-keyed by another editor here", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    holdHere("keyid2keyid2key2");
    world.clip = { ...encryptedClip("keyid2keyid2key2"), version: 2 };
    broadcast({ event: "changed", payload: {} });
    await flushPending();

    expect(a.queryText(/enter the passphrase/i)).toBeNull();
    expect(a.text()).toBe("hello");
    expect(world.derivedWith).toHaveLength(1);
  });

  it("stays open once another device gives the clip a new key that kept this tab's slot", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    // A link removed elsewhere: a new key, its passphrase's slot wrapped again under it.
    world.clip = { ...encryptedClip("keyid2keyid2key2"), version: 2 };
    broadcast({ event: "changed", payload: {} });
    await flushPending();

    expect(a.queryText(/enter the passphrase/i)).toBeNull();
    expect(a.text()).toBe("hello");
    expect(tabKeysHere().held("my-clip")?.keyId).toBe("keyid2keyid2key2");
    expect(world.derivedWith).toHaveLength(1);
  });

  it("keeps the words typed under the old key when the new key held here opens the clip", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    world.failSave = 503;
    const attempts = world.saveAttempts;
    a.type("hello, mine");
    await untilSaveAttempted(attempts);
    holdHere("keyid2keyid2key2");
    world.clip = { ...encryptedClip("keyid2keyid2key2"), version: 2 };
    broadcast({ event: "changed", payload: {} });
    await flushPending();

    expect(a.queryText(/enter the passphrase/i)).toBeNull();
    world.failSave = null;
    await eventually(() => expect(a.text()).toBe("hello, mine"));
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("holds the key of a clip saved as a new clip, for the new clip's page", async () => {
    world.clip = encryptedClip();
    const a = await openUnlocked();
    world.clip = null; // expired
    a.type("hello, unsaved");
    await a.findText(/expired or was deleted/i);
    fireEvent.click(within(document.body).getByRole("button", { name: "Save as a new clip" }));

    await eventually(() => expect(world.saves).toBe(1));
    const copy = world.slugs.at(-1) ?? "";
    expect(copy).not.toBe("my-clip");
    // A key of its own, opened through a slot of the same passphrase.
    const held = tabKeysHere().held(copy);
    expect(held?.keyId).toBe(storedClip().keyId);
    expect(held?.keyId).not.toBe("keyidkeyidkeyid0");
    expect(held?.opener).toMatchObject({ kind: "passphrase", salt: PASSPHRASE_SALT });
  });
});
