// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import "../test/mock-clip-modules";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import {
  eventually,
  openTab,
  openTwoTabs,
  pastSaveDebounce,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { leavingAsks } from "../test/leaving";
import { flushPending, pastLongestSaveRetry } from "../test/waits";

setupClipEditorTests();

const REFUSALS = MESSAGES.en.api.refusals;

describe("ClipEditor on a site with no room for now", () => {
  it("says a new clip found no room, keeps its text, and makes it once there is room", async () => {
    world.clip = null;
    world.siteDatabaseFull = true;
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.type("mine");

    await a.findText(REFUSALS.siteFull);
    expect(world.clip).toBeNull();
    expect(a.text()).toBe("mine");
    expect(a.hasRescueBanner()).toBe(false);
    expect(leavingAsks()).toBe(true);
    // Held, not retried: the site is asked again only as the text changes.
    const attempts = world.saveAttempts;
    await pastLongestSaveRetry();
    expect(world.saveAttempts).toBe(attempts);

    world.siteDatabaseFull = false;
    a.type("mine, still");
    await eventually(() => expect(serverContent()).toBe("mine, still"));
  });

  it("says its network stored its day's worth, and keeps the text it typed since", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.addressSpent = true;
    a.type("hello, and more");

    await a.findText(REFUSALS.addressBudgetSpent);
    expect(serverContent()).toBe("hello");
    expect(a.text()).toBe("hello, and more");
    expect(leavingAsks()).toBe(true);
    const attempts = world.saveAttempts;
    await pastLongestSaveRetry();
    expect(world.saveAttempts).toBe(attempts);

    // What it types goes as updates, each of which stores more: shorter text is held too.
    a.type("hi");
    await a.findText(REFUSALS.addressBudgetSpent);
    expect(serverContent()).toBe("hello");
    expect(a.text()).toBe("hi");
  });

  it.each([
    ["a new clip", null],
    ["a clip that exists", clipFixture()],
  ])("says the text of %s isn't saved until Retry finds room", async (_, clip) => {
    world.clip = clip;
    world.addressSpent = true;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe(clip?.content ?? ""));
    a.type("held text");
    await a.findText(REFUSALS.addressBudgetSpent);
    expect(a.queryText(/not saved yet/i)).toBeNull();
    expect(announcedLines("polite")).toContain(MESSAGES.en.clip.save.notSaved);

    // Still no room: it says why again, and stays unsaved.
    const attempts = world.saveAttempts;
    await a.retrySave();
    await eventually(() => expect(world.saveAttempts).toBeGreaterThan(attempts));
    await eventually(() => expect(a.offersSaveRetry()).toBe(true));

    world.addressSpent = false;
    await a.retrySave();
    await eventually(() => expect(serverContent()).toBe("held text"));
    await eventually(() => expect(a.offersSaveRetry()).toBe(false));
  });

  it("says a deletion is past its network's day of whole saves, and keeps it unsaved", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.addressRewroteItsDay = true;
    a.type("he");

    await a.findText(REFUSALS.addressBudgetSpent);
    expect(serverContent()).toBe("hello");
    expect(a.text()).toBe("he");
    expect(leavingAsks()).toBe(true);
  });

  it.each(["addressReadsSpent", "siteReadsSpent"] as const)(
    "says why a clip doesn't open past a day of reads: %s",
    async (code) => {
      world.readsSpent = code;
      const a = openTab();
      await a.findText(REFUSALS[code]);
      expect(a.hasRescueBanner()).toBe(false);
    },
  );

  it("says why words typed on a name taken meanwhile aren't saved, and sends them no more", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    world.clip = clipFixture({ content: "theirs", isOwner: false });
    world.readsSpent = "siteReadsSpent";
    a.type("mine");

    await a.findText(REFUSALS.siteReadsSpent);
    const { saveAttempts, gets } = world;
    await pastLongestSaveRetry();
    await pastLongestSaveRetry();
    expect(world.saveAttempts).toBe(saveAttempts);
    expect(world.gets).toBe(gets);
    expect(a.text()).toBe("mine");
    expect(serverContent()).toBe("theirs");
  });

  it("keeps an open clip's text, and the words typed since, past a day of reads", async () => {
    const { a, b } = await openTwoTabs();
    world.readsSpent = "siteReadsSpent";
    // Saved over by another device first: the save is sent nothing to catch up from.
    world.savedFirst = ["theirs"];
    a.type("he");
    await a.findText(REFUSALS.siteReadsSpent);
    expect(a.text()).toBe("he");
    expect(serverContent()).toBe("theirs");
    expect(leavingAsks()).toBe(true);
    expect(b.text()).not.toBe("");
  });

  it("offers the text it couldn't save once the editor closes", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.addressSpent = true;
    a.type("hello, and more");
    await a.findText(REFUSALS.addressBudgetSpent);
    a.close();
    await flushPending();

    const reopened = openTab();
    await eventually(() => expect(reopened.text()).toBe("hello"));
    expect(await reopened.copyRescued()).toBe("hello, and more");
  });

  it("says an upload is past its network's day, loading nothing", async () => {
    const { a } = await openTwoTabs();
    const loads = world.gets;
    world.addressSpent = true;
    a.paste(new File(["hi"], "a.txt", { type: "text/plain" }));

    await a.findText(MESSAGES.en.clip.files.uploadFailed(REFUSALS.addressBudgetSpent));
    await pastSaveDebounce();
    expect(world.gets).toBe(loads);
    expect(world.uploadBodies).toEqual([]);
    expect(world.clip?.files).toEqual([]);
  });
});
