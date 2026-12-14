// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { api, ApiError } from "#/shared/api";
import { replaceText, seedClientId, seedDoc } from "#/shared/crdt";
import { verbatim } from "#/shared/i18n";
import { toBase64 } from "#/shared/lib";
import { rescue } from "../model/text/rescued";
import {
  broadcast,
  eventually,
  expectConverged,
  openTab,
  openTwoTabs,
  sentText,
  setupClipEditorTests,
  setupUser,
  type Tab,
  closeWhileSaveFails,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { handOverKey } from "../test/fake-crypto";
import { serverText, serverContent } from "../test/fake-server-text";
import {
  CLIP_PASSPHRASE,
  clipFixture,
  newPassphraseFor,
  world,
  storedClip,
} from "../test/fake-world";
import { holdAt, holdMarked, holdNextAppend } from "../test/held-requests";
import { leavingAsks } from "../test/leaving";
import { flushPending, pastLongestSaveRetry } from "../test/waits";

setupClipEditorTests();

/** When the default clip was created, as the fake world makes it. */
const CREATED_AT = clipFixture().createdAt;

describe("ClipEditor words a save can't send", () => {
  it("locks a clip whose text no longer decrypts under its key, offering words, and stops saving", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.failSave = 503;
    world.failSaveRetryAfterMs = 60_000;
    a.type("hello, mine");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;
    // Same key id, but bytes this key didn't seal: a corrupt or misbehaving writer.
    world.clip = { ...world.clip, content: "unreadable", version: world.clip.version + 1 };
    broadcast({ event: "changed", payload: {} });

    await a.findText(/this clip is encrypted/i);
    expect(await a.copyRescued()).toBe("hello, mine");
    const attempts = world.saveAttempts;
    await pastLongestSaveRetry();
    expect(world.saveAttempts).toBe(attempts);
  });

  it("trusts no text from the channel of a burn-after-read clip", async () => {
    world.clip = clipFixture({ burnAfterRead: true });
    const { a, b } = await openTwoTabs();

    broadcast({
      event: "saved",
      payload: { createdAt: CREATED_AT, version: 99, encrypted: false },
    });
    const forged = seedDoc("hello", "hello");
    replaceText(forged, "injected", "forger");
    broadcast({
      event: "update",
      payload: {
        update: toBase64(Y.encodeStateAsUpdateV2(forged)),
        root: seedClientId("hello"),
        encrypted: false,
      },
    });
    await flushPending();
    expect(a.text()).toBe("hello");
    expect(b.text()).toBe("hello");
  });

  it("stops sending the text once another device turns on burn-after-read", async () => {
    const { a, b } = await openTwoTabs();
    await a.toggleBurn();
    await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));

    a.type("after burn");
    await expectConverged("after burn", a, b);
    expect(sentText("after burn")).toBe(false);
  });

  it("never stores ciphertext in a clip made plain while the words were being encrypted", async () => {
    handOverKey();
    world.slowEncryptMs = 1_000;
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("slow words");
    await pastSaveDebounce(); // the save is encrypting
    world.clip = { ...world.clip, encrypted: false, keyId: null, content: "hello", version: 2 };
    broadcast({ event: "changed", payload: {} });
    await pastLongestSaveRetry();

    expect(serverContent()).toBe("hello");
    expect(await a.copyRescued()).toBe("slow words");
  });

  it("asks before the tab closes while it offers words to copy", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    await closeWhileSaveFails(old, "old words");
    world.clip = {
      ...storedClip(),
      content: "newer text",
      version: storedClip().version + 1,
    };
    await pastLongestSaveRetry();
    const reopened = openTab();
    await eventually(() => expect(reopened.hasRescueBanner()).toBe(true));
    expect(leavingAsks()).toBe(true);
  });

  it("offers the same words again when typed again after they were dismissed", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const user = setupUser();
    const rekeyAndType = async () => {
      // Re-encrypted under a new passphrase; this tab hasn't heard yet.
      const version = storedClip().version + 1;
      const rekeyed = newPassphraseFor(`keyidkeyidkeyid0${version}`, `pass ${version}`);
      world.clip = { ...storedClip(), ...rekeyed, version };
      a.type("my words");
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
    };
    await rekeyAndType();
    await user.click(within(document.body).getByRole("button", { name: "Dismiss" }));
    const version = storedClip().version;
    await user.type(within(document.body).getByLabelText("Passphrase"), `pass ${version}{Enter}`);
    await eventually(() => expect(a.text()).toBe("hello"));

    await rekeyAndType();
    expect(await a.copyRescued()).toBe("my words");
  });

  it("refuses words encrypted with a key replaced elsewhere, and offers them", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // Re-encrypted under a new passphrase; this tab hasn't heard yet.
    world.clip = { ...world.clip, keyId: "newkeyidnewkeyid", version: world.clip.version + 1 };
    a.type("my words");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    await pastLongestSaveRetry();

    expect(world.saves).toBe(0);
    expect(serverContent()).toBe("enc:hello");
    expect(await a.copyRescued()).toBe("my words");
  });

  it("never sends plain words to a clip encrypted meanwhile, while its reload is slow", async () => {
    const { b } = await openTwoTabs();
    const answerReload = holdAt("getGate");
    // Another device turned encryption on; this tab hasn't heard yet.
    world.clip = clipFixture({
      encrypted: true,
      keyId: "keyidkeyidkeyid0",
      content: "enc:hello",
      version: 2,
    });
    b.type("secret words");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    await pastLongestSaveRetry(); // the reload has no response yet
    await answerReload();
    await pastLongestSaveRetry();

    // The one save sent while this tab still saw an unencrypted clip was refused; none followed it.
    expect(world.bodies).toEqual([expect.objectContaining({ expectKeyId: null })]);
    expect(await b.copyRescued()).toBe("secret words");
  });

  it("offers the words to copy when a save is refused because encryption was turned off", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { b } = await openTwoTabs();
    world.clip = clipFixture({ content: "plain now", version: 5 }); // turned off elsewhere
    world.failSave = 409;
    b.type("mine");

    await eventually(() => expect(b.hasRescueBanner()).toBe(true));
    expect(b.text()).toBe("plain now");
  });

  it("offers words typed just before another device turned encryption off", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { b } = await openTwoTabs();
    b.type("my words");
    world.clip = clipFixture({ content: "plain now", version: 5 });
    broadcast({ event: "changed", payload: {} });

    await eventually(() => expect(b.text()).toBe("plain now"));
    expect(await b.copyRescued()).toBe("my words");
  });

  it("seals a reader's page and offers its words when the creator turns on burn-after-read unheard", async () => {
    const { b } = await openTwoTabs();
    // No broadcast reaches this tab.
    world.clip = { ...storedClip(), burnAfterRead: true, isOwner: false, version: 2 };
    b.type("my words");

    await b.findText(/this clip will self-destruct/i);
    expect(await b.copyRescued()).toBe("my words");
  });

  it("keeps a whole save off a burn-after-read clip once the server no longer takes the tab for its creator", async () => {
    world.clip = clipFixture({ burnAfterRead: true });
    const { b } = await openTwoTabs();
    const versionBefore = world.clip.version;
    // Its owner token gone: the clip and its version are as the tab loaded them.
    world.clip = { ...world.clip, isOwner: false };
    // Replacing the text deletes stored text, so it goes as a whole save.
    b.type("my words");

    await b.findText(/this clip will self-destruct/i);
    expect(world.bodies.some((body) => body.content === "my words")).toBe(true);
    expect(serverContent()).toBe("hello");
    expect(world.clip.version).toBe(versionBefore);
    expect(await b.copyRescued()).toBe("my words");
  });

  it("offers no words once a save in flight lands, though a fetch found the clip re-keyed", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { b } = await openTwoTabs();
    const answerSave = holdMarked("slow", "landed");
    b.type("landed words");
    await eventually(() => expect(serverText()).toBe("landed words"));
    // Re-encrypted elsewhere over the text just saved; this tab hears before its save's response.
    world.clip = {
      ...storedClip(),
      keyId: "newkeyidnewkeyid",
      version: storedClip().version + 1,
    };
    broadcast({ event: "changed", payload: {} });
    await b.findText(/enter the passphrase/i);
    expect(b.hasRescueBanner()).toBe(false);

    await answerSave();
    await pastLongestSaveRetry();
    expect(b.hasRescueBanner()).toBe(false);
  });

  describe("words a save in flight carries when a fetch finds the clip re-keyed", () => {
    /**
     * Has `tab` send `words`, held (and failed with `fail`), then re-keys the clip elsewhere
     * before they arrive; `meanwhile` runs once they are on their way.
     */
    async function reKeyWhileSending(
      tab: Tab,
      words: string,
      { fail, meanwhile }: { fail?: ApiError; meanwhile?: () => Promise<void> } = {},
    ) {
      const release = holdNextAppend(fail);
      tab.type(words);
      await eventually(() => expect(world.bodies.length).toBe(0));
      await pastSaveDebounce();
      await meanwhile?.();
      world.clip = {
        ...storedClip(),
        keyId: "newkeyidnewkeyid",
        version: storedClip().version + 1,
      };
      broadcast({ event: "changed", payload: {} });
      await tab.findText(/enter the passphrase/i);
      return release;
    }

    async function openEncrypted() {
      handOverKey();
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:hello",
      });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      return a;
    }

    it("offers them once the save is refused", async () => {
      const a = await openEncrypted();
      const release = await reKeyWhileSending(a, "hello my words");
      expect(a.hasRescueBanner()).toBe(false);
      expect(leavingAsks()).toBe(true);

      await release();
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      expect(await a.copyRescued()).toBe("hello my words");
    });

    it("offers them after words offered while they waited", async () => {
      const a = await openEncrypted();
      const release = await reKeyWhileSending(a, "hello my words");
      // A closed editor's rescued text, handed to this one meanwhile.
      a.handWords(rescue("closed", verbatim("r"), null));

      await release();
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      expect(await a.copyRescued()).toBe("closed\n\nhello my words");
    });

    it("asks before the tab closes while they wait behind other work, the save refused", async () => {
      const a = await openEncrypted();
      // An expiry change queued behind the save, with no response until the test sends one.
      const release = await reKeyWhileSending(a, "hello my words", {
        meanwhile: () => a.addTime("+1h"),
      });
      await release();
      await flushPending();
      expect(a.hasRescueBanner()).toBe(false);
      expect(leavingAsks()).toBe(true);

      act(() => world.expiryRequests[0]?.answer(null));
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      expect(await a.copyRescued()).toBe("hello my words");
    });

    it("offers none of them once unlocked, though the save then fails for a while", async () => {
      const a = await openEncrypted();
      const release = await reKeyWhileSending(a, "hello my words", {
        fail: new ApiError(503, "refused"),
      });
      await a.unlock(CLIP_PASSPHRASE);
      await eventually(() => expect(a.text()).toBe("hello my words"));

      await release();
      await pastLongestSaveRetry();
      expect(serverContent()).toBe("enc:hello my words");
      expect(a.hasRescueBanner()).toBe(false);
    });

    it("merges them once unlocked before the save is refused", async () => {
      const a = await openEncrypted();
      const release = await reKeyWhileSending(a, "hello my words");
      await a.unlock(CLIP_PASSPHRASE);
      await eventually(() => expect(a.text()).toBe("hello my words"));

      await release();
      await pastLongestSaveRetry();
      expect(serverContent()).toBe("enc:hello my words");
      expect(a.hasRescueBanner()).toBe(false);
    });

    // Refused as stale before its key is checked (a re-key moves the version), so stored on retry.
    it("stores a whole save's words under the new key once unlocked before the save is refused", async () => {
      const a = await openEncrypted();
      const send = api.saveText.bind(api);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      vi.spyOn(api, "saveText").mockImplementationOnce(async (...args) => {
        await held;
        return send(...args);
      });
      // A deletion goes out as a whole save, not an append.
      a.type("help");
      await pastSaveDebounce();
      world.clip = {
        ...storedClip(),
        keyId: "newkeyidnewkeyid",
        version: storedClip().version + 1,
      };
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      await a.unlock(CLIP_PASSPHRASE);
      await eventually(() => expect(a.text()).toBe("help"));

      act(() => release());
      await pastLongestSaveRetry();
      expect(serverContent()).toBe("enc:help");
      expect(a.hasRescueBanner()).toBe(false);
    });
  });

  it("offers no words once a save in flight lands, though a fetch found the clip sealed", async () => {
    const { b } = await openTwoTabs();
    const answerSave = holdMarked("slow", "landed");
    b.type("landed words");
    await eventually(() => expect(serverText()).toBe("landed words"));
    // The creator turns on burn-after-read after the text committed.
    world.clip = {
      ...storedClip(),
      burnAfterRead: true,
      isOwner: false,
      version: storedClip().version + 1,
    };
    broadcast({ event: "changed", payload: {} });
    await b.findText(/this clip will self-destruct/i);

    await answerSave();
    await pastLongestSaveRetry();
    expect(b.hasRescueBanner()).toBe(false);
  });

  it("offers a reader's unsaved words when the creator turns on burn-after-read", async () => {
    world.clip = { ...storedClip(), isOwner: false };
    const { b } = await openTwoTabs();
    b.type("my words");
    world.clip = { ...storedClip(), burnAfterRead: true, version: 2 };
    broadcast({ event: "changed", payload: {} });

    await b.findText(/this clip will self-destruct/i);
    expect(await b.copyRescued()).toBe("my words");
  });
});
