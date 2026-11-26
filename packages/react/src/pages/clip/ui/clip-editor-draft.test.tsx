// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { clipInTab } from "../model/session/clip-in-tab";
import { broadcast, eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { hidePage, showPage } from "../test/page-visibility";
import {
  setupDraftTests,
  read,
  stored,
  asEarlierLoad,
  keptEarlier,
  typeOffline,
  DRAFTS_KEY,
} from "../test/tab-drafts";
import { pastLongestSaveRetry, untilSaveAttempted } from "../test/waits";

setupClipEditorTests();
setupDraftTests();

describe("ClipEditor keeping a plain clip's unsaved words in the tab while it is hidden", () => {
  it("keeps a plain clip's unsaved words while the page is hidden", async () => {
    await typeOffline("offline words");
    expect(stored()).toBeNull();
    hidePage();
    expect(stored()).toBe("offline words");
  });

  it("keeps them when the page is left, too", async () => {
    await typeOffline("offline words");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(stored()).toBe("offline words");
  });

  it("drops them when the page is shown again", async () => {
    await typeOffline("offline words");
    hidePage();
    showPage();
    expect(stored()).toBeNull();
  });

  it("drops them once they are saved while the page is hidden", async () => {
    await typeOffline("offline words");
    hidePage();
    world.failSave = null;
    await eventually(() => expect(serverContent()).toBe("offline words"));
    await eventually(() => expect(stored()).toBeNull());
  });

  it("keeps words still on screen once the clip is gone", async () => {
    const a = await typeOffline("offline words");
    world.clip = null;
    world.failSave = null;
    await a.findText(/expired or was deleted/i);
    hidePage();
    expect(stored()).toBe("offline words");
  });

  it.each(["hell", ""])(
    "keeps an unsaved doc of %j beside offered words that hold its text",
    async (text) => {
      keptEarlier("hello world");
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      world.failSave = 503;
      const attempts = world.saveAttempts;
      a.type(text);
      await untilSaveAttempted(attempts);
      hidePage();
      expect(read()).toMatchObject({ words: "hello world", doc: { text } });
    },
  );

  it("keeps words offered when burn-after-read is turned on elsewhere once", async () => {
    const a = await typeOffline("plain words");
    hidePage();
    world.clip = clipFixture({ burnAfterRead: true, isOwner: false, version: 9 });
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.hasRescueBanner()).toBe(true));
    await eventually(() => expect(stored()).toBe("plain words"));
  });

  it("keeps a closed editor's words while its save still retries, and none once saved", async () => {
    const a = await typeOffline("hello, offline words");
    a.close();
    hidePage();
    expect(read()?.doc?.text).toBe("hello, offline words");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(read()?.doc?.text).toBe("hello, offline words");
    world.failSave = null;
    await eventually(() => expect(serverContent()).toBe("hello, offline words"));
    await eventually(() => expect(sessionStorage.getItem(DRAFTS_KEY)).toBeNull());
  });

  it("keeps the words of an editor closed before their first save, once that save fails", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.failSave = 503;
    const attempts = world.saveAttempts;
    a.type("hello, offline words");
    a.close();
    await untilSaveAttempted(attempts);
    hidePage();
    expect(serverContent()).toBe("hello");
    expect(read()?.doc?.text).toBe("hello, offline words");
  });

  it("keeps the words a closed editor gave up until the next editor takes them", async () => {
    const a = await typeOffline("my words");
    a.close();
    // The save gives up: the clip was deleted.
    world.clip = null;
    world.failSave = null;
    await pastLongestSaveRetry();
    hidePage();
    expect(stored()).toBe("my words");
    // A later load of the tab: nothing of this one's memory is left.
    asEarlierLoad();
    clipInTab("my-clip").claimWords(() => {})();
    world.clip = clipFixture();
    const reopened = openTab();
    await eventually(() => expect(reopened.text()).toBe("hello"));
    expect(await reopened.copyRescued()).toBe("my words");
  });
});
