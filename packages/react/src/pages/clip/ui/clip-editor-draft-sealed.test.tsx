// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import "../test/mock-clip-modules";
import { act, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { type ClipPayload } from "#/shared/api";
import { MESSAGES, verbatim } from "#/shared/i18n";
import { clipInTab } from "../model/session/clip-in-tab";
import { rescue } from "../model/text/rescued";
import { sealedAs } from "../model/text/sealed-copy";
import {
  advance,
  broadcast,
  eventually,
  openTab,
  setupClipEditorTests,
  setupUser,
  pastSaveDebounce,
  type Tab,
} from "../test/clip-editor-tabs";
import {
  handOverKey,
  inAnotherTab,
  fakeOpen,
  isFakeSealed,
  linkClip,
  newTab,
} from "../test/fake-crypto";
import { savedElsewhere, serverContent } from "../test/fake-server-text";
import { CLIP_PASSPHRASE, clipFixture, LINK_SECRET, storedClip, world } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { hidePage, showPage } from "../test/page-visibility";
import {
  setupDraftTests,
  stored,
  opened,
  sealedDrafts,
  inStorage,
  asEarlierLoad,
  keptEarlier,
  DRAFTS_KEY,
} from "../test/tab-drafts";
import {
  flushPending,
  pastDraftSeal,
  pastLongestSaveRetry,
  pastResend,
  untilSaveAttempted,
} from "../test/waits";

setupClipEditorTests();
setupDraftTests();

/**
 * Hides the page and has the phone discard it: what the tab kept is all the next load finds,
 * on the clip as it is then, `clip`. The tab's own session is closed and settled first, so
 * nothing of it is left to save the text.
 */
async function discardAndReload(a: Tab, clip: ClipPayload | null) {
  hidePage();
  const kept = sessionStorage.getItem(DRAFTS_KEY);
  if (kept === null) throw new Error("Nothing kept");
  a.close();
  world.failSave = null;
  await pastLongestSaveRetry();
  await eventually(() => expect(world.savesInFlight).toBe(0));
  showPage();
  sessionStorage.setItem(DRAFTS_KEY, kept);
  asEarlierLoad();
  clipInTab("my-clip").claimWords(() => {})();
  world.clip = clip;
}

describe("ClipEditor keeping an encrypted clip's words in the tab, sealed", () => {
  describe("an encrypted clip's words, sealed under its key", () => {
    /**
     * Opens the encrypted clip with its key and types `words` that can't be saved, until their
     * save has failed and their seal for a hide has ended.
     */
    async function typeEncryptedOffline(words: string) {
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
      await pastDraftSeal();
      return a;
    }

    it("are kept sealed, never in plain", async () => {
      await typeEncryptedOffline("hello, secret words");
      hidePage();
      expect(stored()).toBeNull();
      const [kept] = sealedDrafts();
      // A copy of the slots of the key, which open the draft though the clip's key changes.
      expect(kept?.lock).toEqual({ keyId: "keyidkeyidkeyid0", slots: storedClip().keySlots });
      expect(isFakeSealed(kept?.sealed ?? "")).toBe(true);
      expect(inStorage("secret")).toBe(false);
    });

    it("are kept sealed when the page hides at once after typing", async () => {
      const a = await typeEncryptedOffline("hello, secret");
      a.type("hello, secret words");
      hidePage();
      // Sealed again once the page is hidden: what the hide wrote at once is replaced.
      await flushPending();
      const [kept] = sealedDrafts();
      expect(new TextDecoder().decode(fakeOpen(kept?.sealed ?? "", true))).toContain(
        "hello, secret words",
      );
      expect(inStorage("secret")).toBe(false);
    });

    it("merge back into the clip on the next load, once its key opens them", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      await discardAndReload(
        a,
        clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" }),
      );
      const b = inAnotherTab(openTab);
      await eventually(() => expect(serverContent()).toBe("enc:hello, secret words"));
      expect(b.text()).toBe("hello, secret words");
      expect(b.hasRescueBanner()).toBe(false);
    });

    it("merge back into the clip only once its text opened, not offered while it opens", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      await discardAndReload(
        a,
        clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" }),
      );
      world.clip = savedElsewhere("hello there");
      // The clip's state opens slowly; the kept draft, which lacks "there", at once.
      const open = holdMarked("decryptHold", "there");
      const b = inAnotherTab(openTab);
      await flushPending();
      await open();
      await eventually(() => expect(b.text()).toContain("secret words"));
      expect(b.text()).toContain("there");
      expect(b.hasRescueBanner()).toBe(false);
    });

    it("typed under the key, neither merged nor kept in plain once encryption is turned off while they open", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      await discardAndReload(
        a,
        clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" }),
      );
      const open = holdMarked("decryptHold", "secret");
      const b = inAnotherTab(openTab);
      await eventually(() => expect(b.text()).toBe("hello"));
      world.clip = clipFixture({ content: "plain now", version: 9 });
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(b.text()).toBe("plain now"));
      await open();
      await pastLongestSaveRetry();
      hidePage();
      expect(b.text()).toBe("plain now");
      expect(world.bodies.map((body) => body.content)).not.toContain("hello, secret words");
      expect(inStorage("secret")).toBe(false);
      // They wait for their own passphrase instead.
      showPage();
      await eventually(() => expect(b.lockedDraftShown()).toBe(true));
      await b.discardDraft();
    });

    it("sealed under a key the clip no longer uses, open with that key's passphrase", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      // The passphrase changed elsewhere meanwhile.
      const rekeyed = clipFixture({
        encrypted: true,
        keyId: "newkeyidnewkeyid",
        content: "enc:hi",
      });
      await discardAndReload(a, rekeyed);
      world.handedOver = null;
      const b = inAnotherTab(openTab);
      await eventually(() => expect(b.lockedDraftShown()).toBe(true));
      // A region isn't announced as it shows: the page's status says it, through the announcer.
      expect(announcedLines("polite")).toContain(MESSAGES.en.clip.lockedDraft.body);
      await b.unlockDraft(CLIP_PASSPHRASE);
      expect(await b.copyRescued()).toBe("hello, secret words");
      expect(b.lockedDraftShown()).toBe(false);
    });

    it("sealed under a key the clip no longer uses, stay sealed under a wrong passphrase", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      const rekeyed = clipFixture({
        encrypted: true,
        keyId: "newkeyidnewkeyid",
        content: "enc:hi",
      });
      await discardAndReload(a, rekeyed);
      world.handedOver = null;
      const b = inAnotherTab(openTab);
      await eventually(() => expect(b.lockedDraftShown()).toBe(true));
      const saves = world.saveAttempts;
      await b.unlockDraft("not the passphrase");
      await pastSaveDebounce();

      expect(b.lockedDraftShown()).toBe(true);
      expect(b.hasRescueBanner()).toBe(false);
      expect(world.saveAttempts).toBe(saves);
      // Left to the next load otherwise.
      await b.discardDraft();
    });

    it("sealed under a key the clip no longer uses, are dropped only when the user says so", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      await discardAndReload(a, clipFixture({ content: "plain now", version: 9 }));
      const b = inAnotherTab(openTab);
      await eventually(() => expect(b.lockedDraftShown()).toBe(true));
      hidePage();
      expect(sealedDrafts()).toHaveLength(1);
      showPage();
      await b.discardDraft();
      expect(b.lockedDraftShown()).toBe(false);
      hidePage();
      expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull();
    });

    it("typed while it was encrypted, when encryption is turned off elsewhere", async () => {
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
      a.type("secret words");
      await untilSaveAttempted(attempts);
      world.failSave = null;
      world.clip = clipFixture({ content: "plain now", version: 9 });
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      expect(await a.copyRescued()).toBe("secret words");
      hidePage();
      expect(stored()).toBeNull();
    });

    it("typed under a key the clip lost, when encryption is then turned off elsewhere", async () => {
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
      a.type("secret words");
      await untilSaveAttempted(attempts);
      // Another device sets a new passphrase: this tab can't read the clip any more.
      world.clip = clipFixture({
        encrypted: true,
        keyId: "otherkeyidotherk",
        content: "enc:x",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      expect(await a.copyRescued()).toBe("secret words");
      // Then turns encryption off.
      world.failSave = null;
      world.clip = clipFixture({ content: "plain now", version: 10 });
      broadcast({ event: "changed", payload: {} });
      await pastLongestSaveRetry();
      hidePage();
      expect(stored()).toBeNull();
      expect(world.bodies.map((b) => b.content)).not.toContain("secret words");
    });

    it("typed under the key, not even for a moment when encryption is turned off while hidden", async () => {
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
      a.type("secret words");
      await untilSaveAttempted(attempts);
      hidePage();
      const writes = vi.spyOn(Storage.prototype, "setItem");
      world.failSave = null;
      world.clip = clipFixture({ content: "plain now", version: 9 });
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(a.text()).toBe("plain now"));
      await pastDraftSeal();
      expect(writes.mock.calls.some(([, value]) => value.includes("secret words"))).toBe(false);
      writes.mockRestore();
    });

    it("handed to the next editor, hidden before its clip loads", async () => {
      handOverKey();
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:hello",
      });
      const old = openTab();
      await eventually(() => expect(old.text()).toBe("hello"));
      world.failSave = 503;
      const attempts = world.saveAttempts;
      old.type("secret words");
      await untilSaveAttempted(attempts);
      world.failSave = null;
      world.clip = clipFixture({
        encrypted: true,
        keyId: "otherkeyidotherk",
        content: "enc:x",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(old.hasRescueBanner()).toBe(true));
      old.close();

      world.getGate = new Promise(() => {});
      openTab();
      await flushPending();
      hidePage();
      expect(stored()).toBeNull();
      world.getGate = null;
    });

    it("handed to a next editor locked out, kept sealed under the key they were typed under", async () => {
      handOverKey();
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:hello",
      });
      const old = openTab();
      await eventually(() => expect(old.text()).toBe("hello"));
      world.failSave = 503;
      const attempts = world.saveAttempts;
      old.type("secret words");
      await untilSaveAttempted(attempts);
      world.failSave = null;
      const rekeyed = clipFixture({ encrypted: true, keyId: "otherkeyidotherk", content: "enc:x" });
      world.clip = { ...rekeyed, version: 9 };
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(old.hasRescueBanner()).toBe(true));
      old.close();

      const next = openTab();
      await next.findText(/enter the passphrase/i);
      expect(next.hasRescueBanner()).toBe(true);
      hidePage();
      expect(stored()).toBeNull();
      expect(inStorage("secret")).toBe(false);
      expect(sealedDrafts().map((d) => d.lock?.keyId)).toEqual(["keyidkeyidkeyid0"]);

      // A discarded tab's next load opens them with the passphrase they were typed under.
      showPage();
      await discardAndReload(next, rekeyed);
      world.handedOver = null;
      const reloaded = inAnotherTab(openTab);
      await reloaded.unlockDraft(CLIP_PASSPHRASE);
      expect(await reloaded.copyRescued()).toBe("secret words");
    });

    it("typed after the tab last sealed them, kept sealed once the passphrase changes elsewhere", async () => {
      const a = await typeEncryptedOffline("hello first");
      a.type("hello first second");
      await flushPending(); // before the typed text is sealed
      world.clip = clipFixture({
        encrypted: true,
        keyId: "newkeyidnewkeyid",
        content: "enc:x",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      await flushPending();
      hidePage();
      expect(inStorage("second")).toBe(false);
      const kept = sealedDrafts().filter((d) => d.lock?.keyId === "keyidkeyidkeyid0");
      expect(kept.map((d) => opened(d))).toEqual(["hello first second"]);
    });

    it("given up while the page is hidden, kept sealed once their copy is", async () => {
      const a = await typeEncryptedOffline("hello first");
      hidePage();
      world.slowEncryptMs = 5_000;
      a.type("hello first slow");
      world.clip = clipFixture({
        encrypted: true,
        keyId: "newkeyidnewkeyid",
        content: "enc:x",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      const keptUnderOldKey = () =>
        sealedDrafts().filter((d) => d.lock?.keyId === "keyidkeyidkeyid0");
      expect(keptUnderOldKey()).toEqual([]);
      // Written once the copy is sealed, though nothing else changed since.
      await advance(world.slowEncryptMs);
      expect(keptUnderOldKey().map((d) => opened(d))).toEqual(["hello first slow"]);
      expect(inStorage("slow")).toBe(false);
    });

    it("kept sealed only while hidden and on offer", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      world.clip = clipFixture({
        encrypted: true,
        keyId: "newkeyidnewkeyid",
        content: "enc:x",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      await flushPending();
      hidePage();
      expect(sealedDrafts().length).toBeGreaterThan(0);
      showPage();
      expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull();
      await setupUser().click(within(document.body).getByRole("button", { name: "Dismiss" }));
      hidePage();
      expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull();
    });

    it("kept sealed under the old key only until this tab takes the new one", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      world.clip = clipFixture({
        encrypted: true,
        keyId: "newkeyidnewkeyid",
        content: "enc:hello",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      await flushPending();
      hidePage();
      expect(sealedDrafts().map((d) => d.lock?.keyId)).toContain("keyidkeyidkeyid0");
      await a.unlock(CLIP_PASSPHRASE);
      await eventually(() => expect(a.text()).toBe("hello, secret words"));
      await pastDraftSeal();
      expect(sealedDrafts().map((d) => d.lock?.keyId)).not.toContain("keyidkeyidkeyid0");
    });

    it("handed over with their own sealed copy, kept beside the tab's sealed draft", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      await pastDraftSeal();
      hidePage();
      const lock = { keyId: "keyidkeyidkeyid0", slots: storedClip().keySlots };
      const copy = { lock, sealed: "copy" };
      const handed = rescue("handed", verbatim("r"), sealedAs(copy));
      a.handWords(handed);
      expect(a.hasRescueBanner()).toBe(true);
      expect(sealedDrafts().map((d) => d.sealed)).toContain("copy");
    });

    it("kept apart from plain words offered beside them", async () => {
      const a = await typeEncryptedOffline("hello, secret words");
      const rekeyed = clipFixture({
        encrypted: true,
        keyId: "newkeyidnewkeyid",
        content: "enc:hi",
      });
      await discardAndReload(a, rekeyed);
      world.handedOver = null;
      const b = inAnotherTab(openTab);
      await b.unlockDraft(CLIP_PASSPHRASE);
      b.handWords(rescue("plain words", verbatim("r"), "plain"));
      expect(await b.copyRescued()).toBe("hello, secret words\n\nplain words");
      hidePage();
      expect(stored()).toBe("plain words");
      expect(sealedDrafts().map((d) => d.lock?.keyId)).toEqual(["keyidkeyidkeyid0"]);
      expect(inStorage("secret")).toBe(false);
    });

    it("offered before this tab encrypted the clip, never kept in plain once its key is lost", async () => {
      keptEarlier("plain words");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      await flushPending();
      world.clip = clipFixture({
        encrypted: true,
        keyId: "otherkeyidotherk",
        content: "enc:x",
        version: 20,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      hidePage();
      expect(inStorage("plain words")).toBe(false);
      expect(sealedDrafts()).toHaveLength(1);
    });

    it("offered before this tab encrypted the clip unanswered, kept sealed once it is answered", async () => {
      keptEarlier("plain words");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      world.loseNextAnswer = true;
      world.failGet = 503;
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      world.failGet = null;
      broadcast({ event: "changed", payload: {} });
      await flushPending();
      expect(a.queryText(/this clip is encrypted/i)).toBeNull();
      world.clip = clipFixture({
        encrypted: true,
        keyId: "otherkeyidotherk",
        content: "enc:x",
        version: 20,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      // Retried, the change is recognized as committed and answered with the clip as it is now.
      await pastResend(0);
      hidePage();
      expect(inStorage("plain words")).toBe(false);
    });

    it("offered before this tab encrypted the clip, never kept in plain by the next editor", async () => {
      keptEarlier("plain words");
      const old = openTab();
      await eventually(() => expect(old.text()).toBe("hello"));
      const open = holdAt("settingGate");
      const encrypting = old.encrypt("correct horse");
      await flushPending();
      old.close();
      await open();
      await act(() => encrypting);
      await eventually(() => expect(world.clip?.encrypted).toBe(true));

      const next = openTab();
      await eventually(() => expect(next.hasRescueBanner()).toBe(true));
      world.clip = clipFixture({ content: "plain now", version: 20 });
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(next.text()).toBe("plain now"));
      hidePage();
      expect(inStorage("plain words")).toBe(false);
    });

    it("offered before this tab encrypted the clip, kept sealed by a next editor without its key", async () => {
      keptEarlier("plain words");
      const old = openTab();
      await eventually(() => expect(old.text()).toBe("hello"));
      await old.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      old.close();
      // Its encryption turned off elsewhere before the next editor opens: it never holds the key.
      world.clip = clipFixture({ content: "plain now", version: 20 });

      const next = openTab();
      await eventually(() => expect(next.text()).toBe("plain now"));
      expect(await next.copyRescued()).toBe("plain words");
      hidePage();
      expect(inStorage("plain words")).toBe(false);
      expect(sealedDrafts().map((d) => d.lock?.keyId)).toHaveLength(1);
    });

    it("kept in plain while this tab's encryption goes unanswered, dropped once it is answered", async () => {
      keptEarlier("slow plain words");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      world.loseNextAnswer = true;
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      world.failSave = 503;
      await a.findText(/trying again/i);
      hidePage();
      expect(stored()).toBe("slow plain words");
      world.slowEncryptMs = 5_000;
      world.failSave = null;
      // Retried, and its response arrives before the first seal under the key ends.
      await pastResend(0);
      expect(inStorage("slow plain words")).toBe(false);
      await advance(world.slowEncryptMs);
      expect(sealedDrafts().length).toBeGreaterThan(0);
    });

    it("left for the next editor while this tab encrypted the clip, kept sealed by one without its key", async () => {
      keptEarlier("plain words");
      const old = openTab();
      await eventually(() => expect(old.text()).toBe("hello"));
      const open = holdAt("settingGate");
      const encrypting = old.encrypt("correct horse");
      await flushPending();
      old.close();
      await open();
      await act(() => encrypting);
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      world.clip = clipFixture({ content: "plain now", version: 20 });

      const next = openTab();
      await eventually(() => expect(next.text()).toBe("plain now"));
      expect(await next.copyRescued()).toBe("plain words");
      hidePage();
      expect(inStorage("plain words")).toBe(false);
      expect(sealedDrafts()).toHaveLength(1);
    });

    it("offered before this tab failed to encrypt the clip, kept in plain still", async () => {
      keptEarlier("plain words");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      world.failSave = 409;
      await a.encrypt("correct horse");
      await a.findText(MESSAGES.en.api.failed(409));
      expect(world.clip?.encrypted).toBe(false);
      expect(a.hasRescueBanner()).toBe(true);
      hidePage();
      expect(stored()).toBe("plain words");
    });

    it("of a new clip whose passphrase was set before it existed", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.encrypt("correct horse");
      world.failSave = 503;
      const attempts = world.saveAttempts;
      a.type("secret words");
      await untilSaveAttempted(attempts);
      hidePage();
      expect(stored()).toBeNull();
    });

    it("from the moment encryption is turned on", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      const open = holdAt("settingGate");
      a.type("secret words");
      const encrypting = a.encrypt("correct horse");
      await flushPending();
      hidePage();
      expect(stored()).toBeNull();
      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });
      expect(stored()).toBeNull();
      await open();
      await act(() => encrypting);
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
    });
  });
});

describe("ClipEditor keeping words typed under a secret link's key", () => {
  it("offers them on the ended screen after a reload, for a clip never created, sending nothing", async () => {
    window.history.replaceState(null, "", "/clip#my-clip");
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.turnOnSecretLink();
    await eventually(() => expect(window.location.hash).toMatch(/^#my-clip\.k1/));
    const secret = window.location.hash.slice("#my-clip.k1".length);
    world.failSave = 503;
    const attempts = world.saveAttempts;
    a.type("first words");
    await untilSaveAttempted(attempts);
    await pastDraftSeal();
    // No create committed: a reload finds the name free, and the tab no longer holds the key.
    await discardAndReload(a, null);
    const saves = world.saves;
    const b = inAnotherTab(() => openTab("my-clip", secret));
    await b.findText(MESSAGES.en.clip.ended.linkGone);
    expect(await b.copyRescued()).toBe("first words");
    await pastSaveDebounce();
    expect(world.clip).toBeNull();
    expect(world.saves).toBe(saves);
    expect(inStorage("first words")).toBe(false);
  });

  it("offers them on the ended screen once the clip they were typed on is gone, at its full link", async () => {
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    world.failSave = 503;
    const attempts = world.saveAttempts;
    a.type("hello, lost words");
    await untilSaveAttempted(attempts);
    await pastDraftSeal();
    // Deleted elsewhere meanwhile.
    await discardAndReload(a, null);
    const b = inAnotherTab(() => openTab("my-clip", LINK_SECRET));
    await b.findText(MESSAGES.en.clip.ended.linkGone);
    expect(await b.copyRescued()).toBe("hello, lost words");
    expect(world.clip).toBeNull();
    expect(inStorage("lost words")).toBe(false);
  });

  it("offers them once on the next page of the tab, as after a language switch", async () => {
    world.clip = linkClip();
    const a = openTab("my-clip", LINK_SECRET);
    await eventually(() => expect(a.text()).toBe("hello"));
    world.failSave = 503;
    const attempts = world.saveAttempts;
    a.type("hello, lost words");
    await untilSaveAttempted(attempts);
    await pastDraftSeal();
    await discardAndReload(a, null);
    newTab();
    const b = openTab("my-clip", LINK_SECRET);
    await b.findText(MESSAGES.en.clip.ended.linkGone);
    b.close();
    const c = openTab("my-clip", LINK_SECRET);
    await c.findText(MESSAGES.en.clip.ended.linkGone);
    expect(within(document.body).getAllByRole("button", { name: "Copy my changes" })).toHaveLength(
      1,
    );
    expect(await c.copyRescued()).toBe("hello, lost words");
  });
});
