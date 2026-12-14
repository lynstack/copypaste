// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { ClipEditor } from "./clip-editor";
import {
  broadcast,
  eventually,
  openTab,
  openTwoTabs,
  setupUser,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { contentKeyOf, fakeOpen, fakeSeal, handOverKey } from "../test/fake-crypto";
import { idOfKey } from "../test/fake-keys";
import { channelOf, channelsJoined } from "../test/fake-realtime";
import {
  appendedElsewhere,
  clipWithState,
  savedElsewhere,
  serverContent,
} from "../test/fake-server-text";
import { CLIP_PASSPHRASE, clipFixture, keyedBy, world, storedClip } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { flushPending, pastResend, untilSaveAttempted } from "../test/waits";

setupClipEditorTests();

describe("ClipEditor encryption", () => {
  it("derives a new key with the current iteration count, and opens a clip with its own", async () => {
    const { a } = await openTwoTabs();
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    expect(world.derivedWith).toEqual([600_000]);
    expect(world.clip?.keySlots.map((s) => s.kdfIterations)).toEqual([600_000]);

    world.clip = clipFixture({
      encrypted: true,
      keyId: "oldkeyidoldkeyid",
      content: "enc:old clip",
    });
    const { container } = render(<ClipEditor slug="my-clip" />);
    const user = setupUser();
    await user.type(
      await eventually(() => within(container).getByLabelText("Passphrase")),
      "s3cret{Enter}",
    );
    await eventually(() => expect(world.derivedWith).toEqual([600_000, 600_000]));
  });

  it("keeps focus in the panel as encryption is turned on and off, never on the body", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const encryptionPanel = () => within(document.body).getByRole("dialog", { name: "Encryption" });

    // The passphrase's form leaves the panel for the ways the clip opens.
    await a.encrypt("s3cret");
    await eventually(() => expect(a.encryptionSettled()).toBe(true));
    expect(encryptionPanel().contains(document.activeElement)).toBe(true);

    // Remove encryption leaves the panel with encryption.
    await a.turnEncryptionOff();
    await eventually(() => expect(world.clip?.encrypted).toBe(false));
    await eventually(() => expect(encryptionPanel().contains(document.activeElement)).toBe(true));
  });

  it("keeps focus in the panel once encryption is on for a clip not created yet", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    // Its encryption row, nothing left to change in it, shows only how the clip will open.
    await a.encrypt("s3cret");
    await eventually(() => expect(a.encryptionSettled()).toBe(true));
    const panel = within(document.body).getByRole("dialog", { name: "Encryption" });
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it("creates a clip encrypted before its first save with the current iteration count", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.encrypt("s3cret");
    await eventually(() => expect(world.derivedWith).toEqual([600_000]));
    a.type("first words");

    await eventually(() => expect(storedClip().content).toMatch(/^enc#\d+:first words$/));
    expect(storedClip().keySlots.map((s) => s.kdfIterations)).toEqual([600_000]);
  });

  it("encrypts the clip, and devices without the passphrase ask for it", async () => {
    const { a } = await openTwoTabs();
    await a.encrypt("s3cret");

    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    expect(serverContent()).toBe("enc:hello");
    expect(a.text()).toBe("hello");
    await eventually(() =>
      expect(within(document.body).getAllByLabelText("Passphrase")).toHaveLength(1),
    );
  });

  it("opens the clip with its own passphrase only, saying another is wrong", async () => {
    const { a, b } = await openTwoTabs();
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    await b.findText(/this clip is encrypted/i);
    // A's passphrase form, closing, hands focus to its next control, in the document both
    // devices share here: keys typed in B before it does would go there.
    await eventually(() => expect(a.encryptionSettled()).toBe(true));
    await b.unlock("not it");
    await b.findText(/wrong passphrase/i);
    await b.unlock("s3cret");
    await eventually(() => expect(b.text()).toBe("hello"));
  });

  it("stays locked when its passphrase opens the clip's slot but not its text", async () => {
    // A server serving another key's text beside this key's slots: the slot alone is not the key.
    const other = idOfKey.get(contentKeyOf("otherkeyidotherk"));
    world.clip = clipFixture({
      encrypted: true,
      keyId: "keyidkeyidkeyid0",
      content: `enc#${other}:x`,
    });
    const a = openTab();
    await a.findText(/this clip is encrypted/i);
    await a.unlock(CLIP_PASSPHRASE);

    await a.findText(/wrong passphrase/i);
    expect(a.queryText(/this clip is encrypted/i)).not.toBeNull();
  });

  it("leaves the text alone when another device encrypted the clip first, and says so", async () => {
    const { a } = await openTwoTabs();
    // Encrypted elsewhere, and A hasn't heard yet.
    world.clip = {
      ...storedClip(),
      ...keyedBy("theirkeyidtheirk"),
      content: "enc:hello",
      version: 2,
    };
    await a.encrypt("s3cret");

    await a.findText(/clip encryption changed on another device/i);
    expect(world.clip).toMatchObject({
      content: "enc:hello",
      keyId: "theirkeyidtheirk",
      version: 2,
    });
    await a.findText(/this clip is encrypted/i);
  });

  it("leaves a clip made again under the name it missed unencrypted, and says why", async () => {
    const { a } = await openTwoTabs();
    world.clip = clipFixture({ content: "someone else's", createdAt: "2026-02-01T00:00:00.000Z" });
    await a.encrypt("s3cret");

    await a.findText(/deleted and created again on another device/i);
    expect(world.clip).toMatchObject({ content: "someone else's", encrypted: false });
    expect(a.text()).toBe("someone else's");
  });

  it("keeps saving under the clip's new encryption when an older save answers late", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const answer = holdMarked("slow", "AAA");
    const { a } = await openTwoTabs();
    a.type("hello AAA");
    await eventually(() => expect(world.savesInFlight).toBe(1));
    // Another device removes encryption while A's response is in flight.
    world.clip = {
      ...storedClip(),
      encrypted: false,
      keyId: null,
      content: "hello AAA",
      version: 3,
    };
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.text()).toBe("hello AAA"));
    await answer();
    await flushPending();

    a.type("hello AAA, more");
    await eventually(() => expect(serverContent()).toBe("hello AAA, more"));
  });

  it("takes its own encryption change from a refetch that beats the answer, staying unlocked", async () => {
    const { a } = await openTwoTabs();
    const answer = holdAt("settingGate");
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    broadcast({ event: "changed", payload: {} }); // the server's announcement, before its response
    a.type("hello, typed meanwhile");
    await answer();

    await eventually(() => expect(serverContent()).toBe("enc:hello, typed meanwhile"));
    expect(a.queryText(/this clip is encrypted/i)).toBeNull();
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("takes no key from its encryption answer once another passphrase overtook it", async () => {
    const { a } = await openTwoTabs();
    const answer = holdAt("settingGate");
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    // Another device sets its own passphrase while A's response is in flight, and A loads that.
    world.clip = {
      ...storedClip(),
      keyId: "theirkeyidtheirk",
      content: "enc:theirs",
      state: null,
    };
    world.clip = { ...world.clip, version: world.clip.version + 1 };
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip is encrypted/i);
    // The response arrives, its announcement lost: nothing else tells A the clip's key.
    world.announcementsLost = true;
    await answer();
    await flushPending();
    world.announcementsLost = false;

    // A never held the clip's key, so it was never A's encryption that was turned off.
    world.clip = { ...world.clip, encrypted: false, keyId: null, content: "plain" };
    world.clip = { ...world.clip, version: world.clip.version + 1 };
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.text()).toBe("plain"));
    expect(a.queryText(/turned off encryption/i)).toBeNull();
  });

  it("stops turning encryption on, and says why, while other devices' saves keep landing first", async () => {
    const { a } = await openTwoTabs();
    world.savedFirst = ["hello 1", "hello 2", "hello 3", "hello 4", "hello 5", "hello 6"];
    await a.encrypt("s3cret");

    await a.findText(/this clip changed since these words were typed/i);
    expect(world.clip?.encrypted).toBe(false);
    // Each attempt of the change loaded the save committed first, until the attempts ran out.
    expect(world.rekeys).toHaveLength(3);
  });

  it("loads what another device changed first, then encrypts the clip with it", async () => {
    world.clip = clipWithState("hello");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // Another device's text, unheard here, commits on top of the state this tab holds.
    appendedElsewhere("hello there");
    // Loads that brought the clip: the change's own announcement finds it as held (304).
    const loaded = () => world.gets - world.unchangedGets;
    const loadedBefore = loaded();

    await a.encrypt("s3cret");
    await eventually(() => expect(a.encryptionSettled()).toBe(true));
    await flushPending();
    expect(serverContent()).toBe("enc:hello there");
    expect(a.text()).toBe("hello there");
    // A change of the key seals the whole text again: refused as behind, it loads the clip.
    expect(world.caughtUp).toBe(0);
    expect(loaded()).toBe(loadedBefore + 1);
    expect(world.rekeys.map((r) => r.key !== null)).toEqual([true, true]);
  });

  it("takes its own encryption change when the answer was lost, staying unlocked", async () => {
    const { a } = await openTwoTabs();
    const connectsBefore = world.connects;
    world.loseNextAnswer = true;
    const joins = holdAt("joinGate");
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    // Both pages join the new key's channel: one granted while the clip was unencrypted hears
    // nothing after.
    await joins();
    await eventually(() => {
      expect(channelsJoined()).toEqual([channelOf(world.clip)]);
      expect(world.members.size).toBe(2);
    });
    // Each page joined again once, for the new key.
    expect(world.connects).toBe(connectsBefore + 2);

    a.type("hello, typed after");
    await eventually(() => expect(serverContent()).toBe("enc:hello, typed after"));
    expect(a.queryText(/this clip is encrypted/i)).toBeNull();
    expect(a.queryText(/can't reach the server/i)).toBeNull();
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("takes its own encryption change from its answer sent again, though loads fail", async () => {
    const { a } = await openTwoTabs();
    world.loseNextAnswer = true;
    world.failGet = 503;
    const encrypting = a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    await pastResend(0);
    await encrypting;
    world.failGet = null;

    a.type("hello, typed after");
    await eventually(() => expect(serverContent()).toBe("enc:hello, typed after"));
    expect(a.queryText(/this clip is encrypted/i)).toBeNull();
    expect(world.saves).toBe(2);
  });

  it("loads the clip under its key when its encryption, answered once sent again, was saved over", async () => {
    const { a } = await openTwoTabs();
    world.loseNextAnswer = true;
    const encrypting = a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    world.clip = savedElsewhere("hello, theirs");
    await pastResend(0);
    await encrypting;

    await eventually(() => expect(a.text()).toBe("hello, theirs"));
    a.type("hello, theirs, mine");
    await eventually(() => expect(serverContent()).toBe("enc:hello, theirs, mine"));
    expect(a.queryText(/this clip is encrypted/i)).toBeNull();
  });

  it("takes its own change to plain when the answer was lost, offering no words", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a } = await openTwoTabs();
    world.loseNextAnswer = true;
    await a.turnEncryptionOff();
    await eventually(() => expect(world.clip?.encrypted).toBe(false));

    a.type("hello, typed after");
    await eventually(() => expect(serverContent()).toBe("hello, typed after"));
    expect(a.queryText(/can't reach the server/i)).toBeNull();
    expect(a.queryText(/turned off encryption/i)).toBeNull();
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("says so when the clip turns plain after its own turn to plain was shown failing", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a } = await openTwoTabs();
    world.failSave = 409;
    await a.turnEncryptionOff();
    await a.findText(MESSAGES.en.api.failed(409));
    world.failSave = null;

    world.clip = { ...world.clip, encrypted: false, keyId: null, content: "hello", version: 2 };
    broadcast({ event: "changed", payload: {} });
    await a.findText(/turned off encryption/i);
  });

  it("never says a save landed when its refetch found the clip encrypted elsewhere", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = {
      ...storedClip(),
      ...keyedBy("theirkeyidtheirk"),
      content: "enc:hello",
      version: 2,
    };
    a.type("hello, mine");

    await a.findText(/this clip is encrypted/i);
    expect(await a.copyRescued()).toBe("hello, mine");
    // Dismissed, the text stays out once it is unlocked: nothing more is saved.
    await setupUser().click(within(document.body).getByRole("button", { name: "Dismiss" }));
    await pastSaveDebounce();
    const passphrase = within(document.body).getByLabelText("Passphrase");
    await setupUser().type(passphrase, `${CLIP_PASSPHRASE}{Enter}`);
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(a.queryText(/^saved$/i)).toBeNull();
    expect(serverContent()).toBe("enc:hello");
  });

  it("stays locked when a create answers after another device encrypted the clip it made", async () => {
    world.clip = null;
    const answer = holdMarked("slow", "first");
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.type("first words");
    await eventually(() => expect(world.savesInFlight).toBe(1));
    world.clip = {
      ...storedClip(),
      ...keyedBy("theirkeyidtheirk"),
      content: "enc:x",
      version: 2,
    };
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip is encrypted/i);
    await answer();
    await flushPending();

    expect(a.queryText(/this clip is encrypted/i)).not.toBeNull();
    expect(await a.copyRescued()).toBe("first words");
  });

  it("says the load an unlock proves the key with failed, staying locked, then opens once asked again", async () => {
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await a.findText(/this clip is encrypted/i);
    world.failGet = 503;
    await a.unlock("s3cret");
    await a.findText(MESSAGES.en.api.serverError);
    expect(a.queryText(/this clip is encrypted/i)).not.toBeNull();
    world.failGet = null;
    await a.unlock("s3cret");
    await eventually(() => expect(a.text()).toBe("hello"));
  });

  it("opens a clip it couldn't unlock once another device removes its encryption", async () => {
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab(); // no remembered key: locked
    await a.findText(/this clip is encrypted/i);
    world.clip = {
      ...world.clip,
      encrypted: false,
      keyId: null,
      content: "hello plain",
      version: 2,
    };
    broadcast({ event: "changed", payload: {} });

    await eventually(() => expect(a.text()).toBe("hello plain"));
    a.type("hello plain, mine");
    await eventually(() => expect(serverContent()).toBe("hello plain, mine"));
  });

  describe("words unsaved when another device changed the passphrase", () => {
    /** Opens the encrypted clip, types `words` the server can't take, then re-keys it elsewhere. */
    async function lockedOutWith(words: string, rekeyed: () => typeof world.clip) {
      handOverKey();
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:hello",
      });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      world.failSave = 503;
      const attempts = world.saveAttempts;
      a.type(words);
      await untilSaveAttempted(attempts);
      world.clip = rekeyed();
      world.failSave = null;
      broadcast({ event: "changed", payload: {} });
      await a.findText(/this clip is encrypted/i);
      expect(a.hasRescueBanner()).toBe(true);
      return a;
    }

    const unlock = () =>
      setupUser().type(
        within(document.body).getByLabelText("Passphrase"),
        `${CLIP_PASSPHRASE}{Enter}`,
      );

    it("merge into the clip once it is unlocked with the new passphrase", async () => {
      const a = await lockedOutWith("hello, mine", () =>
        savedElsewhere("hello, theirs", "keyid2keyid2key2"),
      );
      await unlock();
      // Inserts at one place merge in the order of their clients' ids.
      const merged = /^enc:hello(, mine, theirs|, theirs, mine)$/;
      await eventually(() => expect(serverContent()).toMatch(merged));
      expect(`enc:${a.text()}`).toBe(serverContent());
      expect(a.hasRescueBanner()).toBe(false);
    });

    it("stay out once their offer was dismissed", async () => {
      const a = await lockedOutWith("hello, mine", () =>
        savedElsewhere("hello, theirs", "keyid2keyid2key2"),
      );
      await setupUser().click(within(document.body).getByRole("button", { name: "Dismiss" }));
      await unlock();
      await eventually(() => expect(a.text()).toBe("hello, theirs"));
      await pastSaveDebounce();
      expect(serverContent()).toBe("enc:hello, theirs");
    });

    it("merge as text when the clip's text grew from another seed meanwhile", async () => {
      const a = await lockedOutWith("hello, mine", () =>
        clipFixture({
          encrypted: true,
          keyId: "keyid2keyid2key2",
          content: "enc:theirs: hello",
          version: 5,
        }),
      );
      await unlock();
      await eventually(() => expect(serverContent()).toBe("enc:theirs: hello, mine"));
      expect(a.text()).toBe("theirs: hello, mine");
      expect(a.hasRescueBanner()).toBe(false);
    });

    it("stay offered to copy where they don't merge with a text grown from another seed", async () => {
      const a = await lockedOutWith("hello, mine", () =>
        clipFixture({
          encrypted: true,
          keyId: "keyid2keyid2key2",
          content: "enc:replaced",
          version: 5,
        }),
      );
      await unlock();
      await eventually(() => expect(a.text()).toBe("replaced"));
      expect(await a.copyRescued()).toBe("hello, mine");
      expect(serverContent()).toBe("enc:replaced");
    });

    it("never join the clip once another device removes its encryption, even re-encrypted", async () => {
      const a = await lockedOutWith("hello, mine", () =>
        savedElsewhere("hello", "keyid2keyid2key2"),
      );
      /** The clip with its doc unchanged, sealed as `encrypted` under `keyId`. */
      const resealed = (encrypted: boolean, keyId: string | null) => {
        const clip = world.clip;
        if (!clip?.state) throw new Error("No clip with a state to reseal");
        const state = fakeOpen(clip.state, clip.encrypted);
        const keyed = keyId === null ? { encrypted: false, keyId, keySlots: [] } : keyedBy(keyId);
        return {
          ...clip,
          ...keyed,
          content: encrypted ? "enc:hello" : "hello",
          state: fakeSeal(state, encrypted),
          version: clip.version + 1,
        };
      };
      world.clip = resealed(false, null);
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(a.text()).toBe("hello"));
      world.clip = resealed(true, "keyid3keyid3key3");
      broadcast({ event: "changed", payload: {} });
      await a.findText(/this clip is encrypted/i);
      await unlock();
      await eventually(() => expect(a.text()).toBe("hello"));
      await pastSaveDebounce();
      expect(serverContent()).toBe("enc:hello");
      expect(await a.copyRescued()).toBe("hello, mine");
    });
  });

  it("saves words typed while encryption was being turned on", async () => {
    const { a } = await openTwoTabs();
    const answer = holdAt("settingGate");
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));

    a.type("hello, typed meanwhile");
    await answer();
    await eventually(() => expect(serverContent()).toBe("enc:hello, typed meanwhile"));
  });

  it("saves words typed while encryption was being turned off", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a } = await openTwoTabs();
    const answer = holdAt("settingGate");
    await a.turnEncryptionOff();
    await eventually(() => expect(world.clip?.encrypted).toBe(false));

    a.type("hello, typed meanwhile");
    await answer();
    await eventually(() => expect(serverContent()).toBe("hello, typed meanwhile"));
  });
});
