// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { defined } from "@copypaste/vitest-config";
import "../test/mock-clip-modules";
import { act } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";
import { setClientConfig } from "#/shared/config";
import { MESSAGES } from "#/shared/i18n";
import { setClientErrorReporter, type ClientErrorReport } from "#/shared/telemetry";
import { NOTHING_NEW_MS } from "./check-for-changes";
import { REJOIN_MAX_MS } from "../model/session/use-recovery-while-not-live";
import {
  advance,
  eventually,
  openTab,
  pastSaveDebounce,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { savedElsewhere, serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { flushPending } from "../test/waits";

setupClipEditorTests();

const WORDS = MESSAGES.en.clip.status;

/** How many checks that reached the server were read to screen readers. */
const checksRead = () =>
  announcedLines("polite").filter((line) => line === WORDS.checkedForChanges).length;

/** Opens the clip on a server without live sync, once the page says so. */
async function openWithoutLiveSync() {
  world.liveSyncUnavailable = true;
  const a = openTab();
  await eventually(() => expect(a.checkButton()).not.toBeNull());
  return a;
}

describe("ClipEditor checking for changes without live sync", () => {
  it("fetches what another device saved, reading each check that reached the server", async () => {
    const a = await openWithoutLiveSync();
    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));
    await eventually(() => expect(checksRead()).toBe(1));

    const gets = world.gets;
    await a.checkForChanges();
    await eventually(() => expect(checksRead()).toBe(2));
    expect(world.gets).toBe(gets + 1);
  });

  it("keeps words typed and not yet saved, merged with what it fetches", async () => {
    const a = await openWithoutLiveSync();
    world.clip = savedElsewhere("hello from elsewhere");
    a.type(" mine");
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toContain("from elsewhere"));
    expect(a.text()).toContain("mine");
    await pastSaveDebounce();
    await eventually(() => expect(serverContent()).toBe(a.text()));
  });

  it("shows the clip another device created under the free name it waits on", async () => {
    world.clip = null;
    const a = await openWithoutLiveSync();
    world.clip = clipFixture({ content: "made elsewhere" });
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toBe("made elsewhere"));
  });

  it("takes no second press while a check runs, sending one request", async () => {
    const a = await openWithoutLiveSync();
    const gets = world.gets;
    const release = holdAt("getGate");
    await a.checkForChanges();
    const checking = a.checkButton();
    expect(checking?.textContent).toBe(WORDS.checkingForChanges);
    // Its words stay the last load's while it runs.
    expect(a.checkWords()).toMatch(/^Loaded at /);
    act(() => checking?.click());
    await flushPending();
    expect(world.gets).toBe(gets + 1);
    await release();
    await flushPending();
    expect(a.checkButton()?.textContent).toBe(WORDS.checkForChanges);
    // A second press let through would fetch again once the first ended (`singleFlight`).
    expect(world.gets).toBe(gets + 1);
  });

  it("says a check couldn't reach the server, keeping the text, until one does", async () => {
    const a = await openWithoutLiveSync();
    world.failGet = 500;
    await a.checkForChanges();
    await eventually(() => expect(a.checkWords()).toBe("Couldn't check"));
    expect(a.text()).toBe("hello");
    expect(announcedLines("polite")).not.toContain(WORDS.checkedForChanges);

    world.failGet = null;
    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));
    expect(a.checkWords()).toMatch(/^Loaded at /);
  });

  it("says nothing new after a check that found the clip as held, for a while, then when it loaded", async () => {
    const a = await openWithoutLiveSync();
    expect(a.checkWords()).toMatch(/^Loaded at \d/);
    await a.checkForChanges();
    await eventually(() => expect(a.checkWords()).toBe("Nothing new"));
    await advance(NOTHING_NEW_MS);
    expect(a.checkWords()).toMatch(/^Loaded at /);

    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));
    expect(a.checkWords()).toMatch(/^Loaded at /);
  });

  it("moves the time it loaded at to each check's answer, found changed or not", async () => {
    const a = await openWithoutLiveSync();
    const first = a.checkWords();
    await advance(2 * 60_000);
    await a.checkForChanges();
    await eventually(() => expect(a.checkWords()).toBe("Nothing new"));
    await advance(NOTHING_NEW_MS);
    expect(a.checkWords()).toMatch(/^Loaded at /);
    expect(a.checkWords()).not.toBe(first);
  });

  it("tells why the page doesn't follow the clip behind its info button", async () => {
    const a = await openWithoutLiveSync();
    await a.openCheckInfo();
    await a.findText(/This server doesn't sync live/);
  });

  // Two pages of one tab: left out, as a page React's `Activity` hid runs no effect, and catches
  // up itself once shown again (`ClipLoader.open`), whatever the page shown fetched meanwhile.

  it("says a host runs without live sync at once, joining nothing and reporting nothing", async () => {
    const reports: ClientErrorReport[] = [];
    setClientErrorReporter((report) => reports.push(report));
    onTestFinished(() => setClientErrorReporter(null));
    setClientConfig({ basePath: "", realtimeDriver: "none" });
    const a = openTab();
    await eventually(() => expect(a.checkButton()).not.toBeNull());
    expect(a.queryText(/Live sync/)).toBeNull();
    expect(a.text()).toBe("hello");
    await advance(REJOIN_MAX_MS);
    expect(world.connects).toBe(0);
    expect(reports).toEqual([]);

    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));
  });

  it("offers no check while live sync runs, or is down in a way joining again can end", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    expect(a.checkButton()).toBeNull();
    act(() => defined([...world.members][0]).onStatus("offline"));
    await a.findText(/Live sync off/);
    expect(a.checkButton()).toBeNull();
  });
});
