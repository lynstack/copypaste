// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { clipInTab } from "../model/session/clip-in-tab";
import { EncryptionChanges } from "../model/session/encryption-changes";
import {
  eventually,
  openTab,
  sentInPlain,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { serverContent, sentToServerInPlain } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdAt, holdNextAppend } from "../test/held-requests";
import { hidePage, showPage } from "../test/page-visibility";
import { setupDraftTests, read, sealedDrafts, inStorage, opened } from "../test/tab-drafts";
import { flushPending, pastLongestSaveRetry, untilSaveAttempted } from "../test/waits";

setupClipEditorTests();
setupDraftTests();

/**
 * Opens two editors of the clip in the tab, the second with a save of "hello, held words" held
 * on its way and more text typed behind it, so it takes no key the first gives the clip.
 */
async function openBesideHeldSave() {
  const a = openTab();
  await eventually(() => expect(a.text()).toBe("hello"));
  const b = openTab();
  await eventually(() => expect(b.text()).toBe("hello"));
  const release = holdNextAppend();
  b.type("hello, held words");
  await pastSaveDebounce();
  b.type("hello, held words and more");
  return { a, b, release };
}

describe("ClipEditor beside another editor of the tab that encrypts the clip", () => {
  describe("before it takes the key", () => {
    it("sends a closed editor's words to no one in plain as the page hides", async () => {
      const { a, b, release } = await openBesideHeldSave();
      b.close();
      const loaded = holdAt("getGate");
      try {
        await a.encrypt("correct horse");
        await eventually(() => expect(world.clip?.encrypted).toBe(true));
        const sentBefore = world.bodies.length;
        hidePage();
        await flushPending();
        expect(sentToServerInPlain(sentBefore, "and more")).toEqual([]);
      } finally {
        await loaded();
        await release();
      }
      await pastSaveDebounce();
      expect(sentToServerInPlain(0, "and more")).toEqual([]);
    });

    it("sends an open editor's typing to no one in plain", async () => {
      const { a, b, release } = await openBesideHeldSave();
      const loaded = holdAt("getGate");
      try {
        await a.encrypt("correct horse");
        await eventually(() => expect(world.clip?.encrypted).toBe(true));
        const sentBefore = world.bodies.length;
        b.type("hello, held words and more secret");
        await pastSaveDebounce();
        hidePage();
        await flushPending();
        expect(sentInPlain("secret")).toBe(false);
        expect(sentToServerInPlain(sentBefore, "secret")).toEqual([]);
      } finally {
        await loaded();
        await release();
      }
      await pastSaveDebounce();
      expect(sentToServerInPlain(0, "secret")).toEqual([]);
    });

    it("keeps the words typed after it landed sealed, as typed and as the page hides", async () => {
      const { a, b, release } = await openBesideHeldSave();
      const loaded = holdAt("getGate");
      try {
        await a.encrypt("correct horse");
        await eventually(() => expect(world.clip?.encrypted).toBe(true));
        b.type("hello, held words and more typed");
        await pastSaveDebounce();
        hidePage();
        expect(sealedDrafts().map(opened)).toEqual(["hello, held words and more typed"]);
        showPage();
        b.type("hello, held words and more typed as it hides");
        hidePage();
        await flushPending();
        expect(sealedDrafts().map(opened)).toEqual([
          "hello, held words and more typed as it hides",
        ]);
        expect(inStorage("typed")).toBe(false);
      } finally {
        await loaded();
        await release();
      }
    });

    it("holds the words of an older clip under the name without retrying, until a load shows the clip", async () => {
      const b = openTab();
      await eventually(() => expect(b.text()).toBe("hello"));
      // Deleted and made again under the name, unseen by this editor.
      world.clip = clipFixture({ createdAt: "2026-02-01T00:00:00.000Z" });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      const loaded = holdAt("getGate");
      const keptBack = EncryptionChanges.prototype.keptBack;
      // A retry with no end never lets time pass: past a bound, it is let through to fail here.
      const checks = vi.spyOn(EncryptionChanges.prototype, "keptBack").mockImplementation(function (
        this: EncryptionChanges,
        key,
        keyId,
      ) {
        return checks.mock.calls.length > 100 ? null : keptBack.call(this, key, keyId);
      });
      try {
        await a.encrypt("correct horse");
        await eventually(() => expect(world.clip?.encrypted).toBe(true));
        const sentBefore = world.bodies.length;
        checks.mockClear();
        b.type("hello, my words");
        await pastLongestSaveRetry();
        expect(checks.mock.calls.length).toBeLessThan(10);
        expect(sentToServerInPlain(sentBefore, "my words")).toEqual([]);
      } finally {
        await loaded();
      }
      // The load shows the clip made since, under the key the tab holds, offering the text to copy.
      await eventually(() => expect(b.hasRescueBanner()).toBe(true));
      expect(sentToServerInPlain(0, "my words")).toEqual([]);
      expect(serverContent()).toBe("enc:hello");
      expect(await b.copyRescued()).toBe("hello, my words");
    });
  });

  describe("once that encryption is undone", () => {
    it("keeps words in plain after encryption is turned off", async () => {
      const { a, release } = await openBesideHeldSave();
      const loaded = holdAt("getGate");
      try {
        await a.encrypt("correct horse");
        await eventually(() => expect(world.clip?.encrypted).toBe(true));
        await eventually(() => expect(clipInTab("my-clip").turningEncryptionOn).toBe(false));
        await a.turnEncryptionOff();
        await eventually(() => expect(world.clip?.encrypted).toBe(false));
        // The page applies the server's response after the server changed, then offers to encrypt.
        await eventually(() => within(document.body).getByRole("button", { name: "Encrypt" }));
        hidePage();
        expect(read()?.doc?.text).toBe("hello, held words and more");
        expect(sealedDrafts()).toEqual([]);
      } finally {
        await loaded();
        await release();
      }
    });

    it("keeps and creates a new clip in plain once the encrypted one was deleted", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      await a.deleteClip();
      await eventually(() => expect(world.clip).toBeNull());
      // Shown again, as a language switch remounts the page.
      a.close();
      const c = openTab();
      await c.findText(/not saved yet/i);
      world.failSave = 503;
      const attempts = world.saveAttempts;
      c.type("new words");
      await untilSaveAttempted(attempts);
      hidePage();
      expect(read()?.doc?.text).toBe("new words");
      expect(sealedDrafts()).toEqual([]);
      world.failSave = null;
      await eventually(() => expect(serverContent()).toBe("new words"));
      expect(world.clip?.encrypted).toBe(false);
    });
  });
});
