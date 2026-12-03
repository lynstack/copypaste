// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { clipInTab } from "../model/session/clip-in-tab";
import {
  advance,
  broadcast,
  eventually,
  openTab,
  setupClipEditorTests,
  setupUser,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { handOverKey, fakeOpen } from "../test/fake-crypto";
import { serverContent } from "../test/fake-server-text";
import { clipFixture, world, storedClip } from "../test/fake-world";
import { holdAt, holdNextAppend } from "../test/held-requests";
import { hidePage } from "../test/page-visibility";
import {
  setupDraftTests,
  read,
  stored,
  sealedDrafts,
  inStorage,
  keptEarlier,
  typeOffline,
  DRAFTS_KEY,
} from "../test/tab-drafts";
import { flushPending, untilSaveAttempted } from "../test/waits";

setupClipEditorTests();
setupDraftTests();

/** Whether some sealed draft of the tab opens to text holding `words`. */
const keptSealed = (words: string) =>
  sealedDrafts().some((d) =>
    new TextDecoder().decode(fakeOpen(d.sealed ?? "", true)).includes(words),
  );

describe("ClipEditor keeping words in the tab while the clip's key changes", () => {
  describe("words a closed editor holds, while another editor of the tab encrypts the clip", () => {
    /** When the closed editor retries its save. */
    const RETRY_MS = 5 * 60_000;

    /**
     * Leaves an editor with text it couldn't save, its saves still retrying, and opens another
     * editor of the clip in the tab (Next.js keeping a page while showing it again), which
     * starts turning encryption on; the server commits it, and its response waits for `land`.
     */
    async function encryptBesideClosedEditor() {
      // Its next try comes long after the encryption change is sent.
      world.failSaveRetryAfterMs = RETRY_MS;
      const closed = await typeOffline("hello, plain words");
      closed.close();
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      world.failSave = null;
      const land = holdAt("settingGate");
      const encrypting = a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      const landed = async () => {
        await land();
        await act(() => encrypting);
        await eventually(() => expect(clipInTab("my-clip").turningEncryptionOn).toBe(false));
      };
      return { a, landed };
    }

    it("are neither kept nor sent in plain while it runs", async () => {
      const { landed } = await encryptBesideClosedEditor();
      const sentBefore = world.bodies.length;
      await advance(RETRY_MS);
      hidePage();
      try {
        expect(inStorage("plain words")).toBe(false);
        const sentInPlain = world.bodies
          .slice(sentBefore)
          .filter((b) => b.encrypted === undefined && b.expectKeyId === null);
        expect(sentInPlain).toEqual([]);
      } finally {
        await landed();
      }
    });

    it("are kept only sealed under its key once it lands", async () => {
      const { landed } = await encryptBesideClosedEditor();
      await landed();
      // The hide's save commits them under its key; until then they are kept sealed.
      hidePage();
      expect(keptSealed("plain words")).toBe(true);
      expect(inStorage("plain words")).toBe(false);
      await eventually(() => expect(serverContent()).toBe("enc:hello, plain words"));
      expect(inStorage("plain words")).toBe(false);
    });

    it("are kept in plain again once it fails", async () => {
      world.failSaveRetryAfterMs = RETRY_MS;
      const closed = await typeOffline("hello, plain words");
      closed.close();
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      hidePage();
      expect(read()?.doc?.text).toBe("hello, plain words");
      world.failSave = 409;
      await a.encrypt("correct horse");
      await a.findText(MESSAGES.en.api.failed(409));
      expect(world.clip?.encrypted).toBe(false);
      expect(read()?.doc?.text).toBe("hello, plain words");
    });

    it("are saved under its key once it lands, never sent in plain", async () => {
      const { a, landed } = await encryptBesideClosedEditor();
      const sentBefore = world.bodies.length;
      await landed();
      await advance(RETRY_MS);
      await eventually(() => expect(serverContent()).toBe("enc:hello, plain words"));
      const sentInPlain = world.bodies
        .slice(sentBefore)
        .filter((b) => b.encrypted === undefined && b.expectKeyId === null);
      expect(sentInPlain).toEqual([]);
      expect(a.hasRescueBanner()).toBe(false);
    });

    it("are dropped from the tab's plain draft as it starts", async () => {
      world.failSaveRetryAfterMs = RETRY_MS;
      const closed = await typeOffline("hello, plain words");
      closed.close();
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      hidePage();
      // The save the hide sends at once fails too.
      await flushPending();
      expect(read()?.doc?.text).toBe("hello, plain words");
      world.failSave = null;
      const land = holdAt("settingGate");
      const encrypting = a.encrypt("correct horse");
      // Long before the closed editor retries, which changes its state.
      await flushPending();
      expect(world.clip?.encrypted).toBe(true);
      try {
        expect(inStorage("plain words")).toBe(false);
      } finally {
        await land();
        await act(() => encrypting);
      }
    });

    it("of a clip not created yet, are created under its key", async () => {
      world.clip = null;
      world.failSaveRetryAfterMs = RETRY_MS;
      const closed = openTab();
      await closed.findText(/not saved yet/i);
      world.failSave = 503;
      const attempts = world.saveAttempts;
      closed.type("secret words");
      await untilSaveAttempted(attempts);
      closed.close();
      const a = openTab();
      await a.findText(/not saved yet/i);
      world.failSave = null;
      await a.encrypt("correct horse");
      const sentBefore = world.bodies.length;
      await advance(RETRY_MS);
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      expect(serverContent()).toBe("enc:secret words");
      expect(world.bodies.slice(sentBefore).filter((b) => b.encrypted === false)).toEqual([]);
    });
  });

  describe("words another open editor of the tab holds, once one encrypts the clip", () => {
    it("are kept only sealed while a save of theirs in flight holds back the key", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      const b = openTab();
      await eventually(() => expect(b.text()).toBe("hello"));
      const release = holdNextAppend();
      b.type("hello, held words");
      await pastSaveDebounce();
      b.type("hello, held words and more");
      // The fetch that would show the clip encrypted to it waits too.
      const load = holdAt("getGate");
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      await flushPending();
      hidePage();
      try {
        expect(keptSealed("held words and more")).toBe(true);
        expect(inStorage("and more")).toBe(false);
      } finally {
        await load();
        await release();
      }
    });

    it("an earlier load kept in plain are kept only sealed by an editor opened after", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      keptEarlier("lost words");
      const load = holdAt("getGate");
      openTab();
      await flushPending();
      hidePage();
      try {
        expect(keptSealed("lost words")).toBe(true);
        expect(inStorage("lost words")).toBe(false);
      } finally {
        await load();
      }
    });
  });

  describe("words typed on a plain clip, once it is encrypted elsewhere", () => {
    it("are kept in plain, as they were typed, while offered to copy", async () => {
      const a = await typeOffline("plain words");
      world.failSave = null;
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:other",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      expect(await a.copyRescued()).toBe("plain words");
      hidePage();
      expect(stored()).toBe("plain words");
      expect(read()?.doc).toBeNull();
      expect(inStorage("other")).toBe(false);
    });

    it("are kept while the page is hidden, an earlier load's too", async () => {
      keptEarlier("plain words");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      hidePage();
      expect(stored()).toBe("plain words");
      world.clip = clipFixture({
        encrypted: true,
        keyId: "otherkeyidotherk",
        content: "enc:x",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      expect(await a.copyRescued()).toBe("plain words");
      expect(stored()).toBe("plain words");
    });

    it("are not kept while this tab turns encryption on itself", async () => {
      keptEarlier("plain words");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      const open = holdAt("settingGate");
      const encrypting = a.encrypt("correct horse");
      await flushPending();
      hidePage();
      try {
        expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull();
      } finally {
        await open();
      }
      await act(() => encrypting);
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      expect(inStorage("plain words")).toBe(false);
    });

    it("are dropped once dismissed", async () => {
      const a = await typeOffline("plain words");
      world.failSave = null;
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:other",
        version: 9,
      });
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(a.hasRescueBanner()).toBe(true));
      await setupUser().click(within(document.body).getByRole("button", { name: "Dismiss" }));
      hidePage();
      expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull();
    });
  });

  describe("words a save in flight carries, while a fetch found the clip changed under it", () => {
    it("are kept in plain once the clip was made burn-after-read", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      const release = holdNextAppend();
      a.type("hello my words");
      await pastSaveDebounce();
      world.clip = { ...storedClip(), burnAfterRead: true, isOwner: false, version: 9 };
      broadcast({ event: "changed", payload: {} });
      await a.findText(/this clip will self-destruct/i);
      expect(a.hasRescueBanner()).toBe(false);
      hidePage();
      try {
        expect(stored()).toBe("hello my words");
      } finally {
        await release();
      }
    });

    it("are kept sealed under the key they were typed under once the clip was re-keyed", async () => {
      handOverKey();
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:hello",
      });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      const release = holdNextAppend();
      a.type("hello my words");
      await pastSaveDebounce();
      world.clip = {
        ...storedClip(),
        keyId: "newkeyidnewkeyid",
        version: storedClip().version + 1,
      };
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      hidePage();
      try {
        await eventually(() => {
          const opened = sealedDrafts().map((d) =>
            new TextDecoder().decode(fakeOpen(d.sealed ?? "", true)),
          );
          expect(opened.some((text) => text.includes("hello my words"))).toBe(true);
        });
        expect(inStorage("my words")).toBe(false);
      } finally {
        await release();
      }
    });
  });
});
