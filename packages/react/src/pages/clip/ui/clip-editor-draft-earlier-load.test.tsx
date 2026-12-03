// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { encodeState, replaceText, seedDoc } from "#/shared/crdt";
import { toBase64 } from "#/shared/lib";
import {
  eventually,
  openTab,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { savedElsewhere, serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { hidePage, showPage } from "../test/page-visibility";
import {
  setupDraftTests,
  read,
  stored,
  keptByEarlierLoad,
  keptDocEarlier,
  keptEarlier,
  inStorage,
  opened,
  sealedDrafts,
  typeOffline,
  DRAFTS_KEY,
} from "../test/tab-drafts";
import { flushPending } from "../test/waits";

setupClipEditorTests();
setupDraftTests();

/** When the default clip was created, as the fake world makes it. */
const CREATED_AT = clipFixture().createdAt;

describe("ClipEditor taking up the words and doc an earlier load of the tab kept", () => {
  describe("a doc an earlier load of the tab kept", () => {
    it("is what a hidden page keeps: its doc, which holds the unsaved words", async () => {
      await typeOffline("hello, offline words");
      hidePage();
      const kept = read();
      expect(kept?.words).toBe("");
      expect(kept?.doc?.text).toBe("hello, offline words");
    });

    it("merges into the clip and is saved, not offered to copy", async () => {
      keptDocEarlier("hello, offline words");
      const a = openTab();
      await eventually(() => expect(serverContent()).toBe("hello, offline words"));
      expect(a.text()).toBe("hello, offline words");
      expect(a.hasRescueBanner()).toBe(false);
      expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull();
    });

    it("merges with what another device saved while the tab was gone", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = savedElsewhere("theirs: hello");
      const a = openTab();
      await eventually(() => expect(serverContent()).toBe("theirs: hello, offline words"));
      expect(a.text()).toBe("theirs: hello, offline words");
      expect(a.hasRescueBanner()).toBe(false);
    });

    it("is saved when its only change was a deletion", async () => {
      keptDocEarlier("hel");
      openTab();
      await eventually(() => expect(serverContent()).toBe("hel"));
    });

    it("is offered to copy, not saved, when typed on a clip that didn't exist yet", async () => {
      world.clip = null;
      const doc = seedDoc("", "");
      replaceText(doc, "new words", "typed");
      keptByEarlierLoad({
        lock: null,
        item: { doc: { text: "new words", state: toBase64(encodeState(doc)), createdAt: null } },
      });
      const a = openTab();
      await a.findText(/not saved yet/i);
      expect(await a.copyRescued()).toBe("new words");
      await pastSaveDebounce();
      expect(world.clip).toBeNull();
    });

    it("is offered to copy, never saved, once its clip is gone", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      expect(await a.copyRescued()).toBe("hello, offline words");
      await pastSaveDebounce();
      expect(world.clip).toBeNull();
    });

    it("is offered to copy when another clip was made under the name since", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = clipFixture({ createdAt: "2026-02-02T00:00:00.000Z" });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      expect(await a.copyRescued()).toBe("hello, offline words");
      await pastSaveDebounce();
      expect(serverContent()).toBe("hello");
    });

    it("is offered to copy when the clip can't be loaded", async () => {
      keptDocEarlier("hello, offline words");
      world.failGet = 500;
      const a = openTab();
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      expect(await a.copyRescued()).toBe("hello, offline words");
    });

    it("is offered to copy when the clip was made burn-after-read and sealed", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = clipFixture({ burnAfterRead: true, isOwner: false });
      const a = openTab();
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      expect(await a.copyRescued()).toBe("hello, offline words");
    });

    it("merges as text when the clip's text grew from another seed", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = clipFixture({ content: "theirs: hello", version: 9 });
      const a = openTab();
      await eventually(() => expect(serverContent()).toBe("theirs: hello, offline words"));
      expect(a.text()).toBe("theirs: hello, offline words");
      expect(a.hasRescueBanner()).toBe(false);
    });

    it("offers only what didn't merge as text, when the clip's text grew from another seed", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = clipFixture({ content: "replaced", version: 9 });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("replaced"));
      expect(await a.copyRescued()).toBe("hello, offline words");
      expect(serverContent()).toBe("replaced");
    });

    it("is offered to copy, kept by a page that kept no text it was typed over", async () => {
      keptDocEarlier("hello, offline words", CREATED_AT, null);
      world.clip = clipFixture({ content: "theirs: hello", version: 9 });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("theirs: hello"));
      expect(await a.copyRescued()).toBe("hello, offline words");
    });

    it("is offered to copy when the clip was encrypted while the tab was gone", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:hello",
      });
      const a = openTab();
      await a.findText(/This clip is encrypted/i);
      expect(await a.copyRescued()).toBe("hello, offline words");
    });

    it("is kept in plain again once offered on a clip encrypted while the tab was gone", async () => {
      keptDocEarlier("hello, offline words");
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:hello",
      });
      const a = openTab();
      await a.findText(/This clip is encrypted/i);
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      hidePage();
      expect(stored()).toBe("hello, offline words");
    });

    it("is kept again if the page is hidden before the clip loads", async () => {
      keptDocEarlier("hello, offline words");
      const load = holdAt("getGate");
      openTab();
      await flushPending();
      hidePage();
      expect(read()?.doc?.text).toBe("hello, offline words");
      await load();
      showPage();
      await eventually(() => expect(serverContent()).toBe("hello, offline words"));
    });

    it("is not kept in plain while another editor of the tab turns encryption on", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      keptDocEarlier("hello, offline words");
      const load = holdAt("getGate");
      openTab();
      await flushPending();
      const land = holdAt("settingGate");
      const encrypting = a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      hidePage();
      try {
        expect(inStorage("offline words")).toBe(false);
      } finally {
        await load();
        await land();
        await act(() => encrypting);
      }
    });

    it("is kept only sealed once another editor of the tab encrypted the clip", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      keptDocEarlier("hello, offline words");
      const load = holdAt("getGate");
      openTab();
      await flushPending();
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      await flushPending();
      hidePage();
      try {
        expect(inStorage("offline words")).toBe(false);
        expect(sealedDrafts().map(opened)).toEqual(["hello, offline words"]);
      } finally {
        await load();
      }
    });

    it("is kept only sealed by an editor opened after another of the tab encrypted the clip", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      keptDocEarlier("hello, offline words");
      const load = holdAt("getGate");
      openTab();
      await flushPending();
      hidePage();
      try {
        expect(inStorage("offline words")).toBe(false);
        expect(sealedDrafts().map(opened)).toEqual(["hello, offline words"]);
      } finally {
        await load();
      }
    });
  });

  describe("words an earlier load of the tab kept", () => {
    it("are offered to copy", async () => {
      keptEarlier("lost words");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      expect(await a.copyRescued()).toBe("lost words");
      expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull();
    });

    it("are offered on a clip that doesn't exist yet", async () => {
      world.clip = null;
      keptEarlier("lost words");
      const a = openTab();
      await a.findText(/not saved yet/i);
      expect(await a.copyRescued()).toBe("lost words");
    });

    it("aren't offered when the clip holds them", async () => {
      keptEarlier("hello");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      await flushPending();
      expect(a.hasRescueBanner()).toBe(false);
    });

    it("are kept again if the page is hidden before the clip loads", async () => {
      keptEarlier("lost words");
      const load = holdAt("getGate");
      const a = openTab();
      await flushPending();
      hidePage();
      expect(stored()).toBe("lost words");
      await load();
      showPage();
      await eventually(() => expect(a.text()).toBe("hello"));
      expect(await a.copyRescued()).toBe("lost words");
    });

    it("are kept again if the page is hidden before they are copied", async () => {
      keptEarlier("lost words");
      const a = openTab();
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      hidePage();
      expect(stored()).toBe("lost words");
    });
  });
});
