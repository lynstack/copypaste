// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as SharedConfig from "#/shared/config";
import type * as SharedLib from "#/shared/lib";
import {
  broadcast,
  eventually,
  expectConverged,
  openTab,
  openTwoTabs,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { savedElsewhere, serverContent } from "../test/fake-server-text";
import { world } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { flushPending, pastLongestSaveRetry } from "../test/waits";

// A cap a few words pass, so saves go out without their state as a clip's history outgrows it.
vi.mock("#/shared/config", async (importOriginal) => ({
  ...(await importOriginal<typeof SharedConfig>()),
  MAX_CRDT_STATE_BYTES: 120,
}));

// A merge that gives up, as on texts too long or too different to merge in time.
const GIVE_UP = "too much to merge";
vi.mock("#/shared/lib", async (importOriginal) => {
  const lib = await importOriginal<typeof SharedLib>();
  return {
    ...lib,
    mergeText: (base: string, ours: string, theirs: string) =>
      ours.includes(GIVE_UP) ? null : lib.mergeText(base, ours, theirs),
  };
});

setupClipEditorTests();

// Each save folds the updates into the state, as at their cap: the save that leaves it out.
beforeEach(() => {
  world.logCap = 0;
});

const long = "a text long enough that its doc passes the state's cap";

describe("ClipEditor folds past the state's cap", () => {
  it("saves without the state, and both devices go on merging from the same seed", async () => {
    const { a, b } = await openTwoTabs();
    a.type(long);
    await eventually(() => expect(serverContent()).toBe(long));
    expect(world.clip?.state).toBeNull();
    await expectConverged(long, a, b);

    // Each save regrows both devices from one seed, so the next edits still merge.
    a.type(`A: ${long}`);
    await expectConverged(`A: ${long}`, a, b);
    b.type(`A: ${long} :B`);
    await expectConverged(`A: ${long} :B`, a, b);
    expect(a.hasRescueBanner() || b.hasRescueBanner()).toBe(false);
  });

  it("merges a device's words typed at once with another's save past the cap, as text", async () => {
    const { a, b } = await openTwoTabs();
    a.type(long);
    await expectConverged(long, a, b);
    a.type(`A: ${long}`);
    b.type(`${long} :B`);
    await expectConverged(`A: ${long} :B`, a, b);
    await eventually(() => expect(serverContent()).toBe(`A: ${long} :B`));
    expect(a.hasRescueBanner() || b.hasRescueBanner()).toBe(false);
  });

  it("merges its words into another device's save without a state, offering those it changed too", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(`Meet on Monday. ${long}`);
    await eventually(() => expect(serverContent()).toBe(`Meet on Monday. ${long}`));
    // Saved elsewhere past the cap, unheard here: its text alone, which seeds a doc anew.
    world.clip = { ...savedElsewhere(`Hi. Meet on Wednesday. ${long}`), state: null };
    a.type(`Meet on Tuesday. ${long} Bye.`);

    await expectConverged(`Hi. Meet on Wednesday. ${long} Bye.`, a);
    expect(await a.copyRescued()).toBe("Tuesday");
  });

  it("says so when its deletion meets another device's change there, in a save without a state", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(`Keep this. Drop this sentence. ${long}`);
    await eventually(() => expect(serverContent()).toBe(`Keep this. Drop this sentence. ${long}`));
    world.clip = { ...savedElsewhere(`Keep this. Drop that sentence. ${long}`), state: null };
    a.type(`Keep this. ${long}`);

    await expectConverged(`Keep this. Drop that sentence. ${long}`, a);
    await a.findText(/some of your edits there weren't kept/i);
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("offers all its unsaved words when merging them with a save without a state gives up", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(long);
    await eventually(() => expect(serverContent()).toBe(long));
    world.clip = { ...savedElsewhere(`Hi. ${long}`), state: null };
    a.type(`${long} ${GIVE_UP}`);

    await expectConverged(`Hi. ${long}`, a);
    await a.findText(/newer changes were saved first/i);
    expect(await a.copyRescued()).toBe(`${long} ${GIVE_UP}`);
  });

  it("keeps words typed while a save without its state runs, and saves them next", async () => {
    const answer = holdMarked("slow", "first");
    const { a, b } = await openTwoTabs();
    a.type(`first ${long}`);
    await eventually(() => expect(world.savesInFlight).toBe(1));
    a.type(`first ${long}, typed meanwhile`);
    await answer();

    await expectConverged(`first ${long}, typed meanwhile`, a, b);
    expect(a.hasRescueBanner() || b.hasRescueBanner()).toBe(false);
  });

  it("keeps words typed while encryption is turned on past the cap", async () => {
    const answer = holdAt("settingGate");
    const { a } = await openTwoTabs();
    a.type(long);
    await eventually(() => expect(serverContent()).toBe(long));
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    a.type(`${long}, typed meanwhile`);
    await answer();

    await eventually(() => expect(serverContent()).toBe(`enc:${long}, typed meanwhile`));
    expect(a.text()).toBe(`${long}, typed meanwhile`);
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("appends past the cap, keeping the state, until the updates are due to be folded", async () => {
    world.logCap = null;
    const { a, b } = await openTwoTabs();
    // Text added, none deleted: each save appends it.
    a.type(`hello ${long}`);
    await expectConverged(`hello ${long}`, a, b);
    a.type(`A: hello ${long}`);
    await expectConverged(`A: hello ${long}`, a, b);
    b.type(`A: hello ${long} :B`);
    await expectConverged(`A: hello ${long} :B`, a, b);
    expect(world.clip?.updates).toHaveLength(3);
    expect(world.bodies.every((body) => body.update !== undefined)).toBe(true);
    expect(a.hasRescueBanner() || b.hasRescueBanner()).toBe(false);
  });

  it("takes a newer text only once its own save without a state has answered", async () => {
    const answer = holdMarked("slow", "AAA");
    const { a, b } = await openTwoTabs();
    a.type(`${long} AAA`); // commits at once; its response waits until let go
    await eventually(() => expect(world.savesInFlight).toBe(1));
    const gets = world.gets;
    broadcast({ event: "changed", payload: {} });
    // B loads the text A's save regrew from its seed, not only the typing A broadcast.
    await eventually(() => expect(world.gets).toBeGreaterThan(gets));
    await eventually(() => expect(b.text()).toBe(`${long} AAA`));
    await flushPending();
    b.type(`${long} AAA BBB`);
    await eventually(() => expect(serverContent()).toBe(`${long} AAA BBB`));
    await answer();

    await expectConverged(`${long} AAA BBB`, a, b);
    await pastLongestSaveRetry();
    expect(serverContent()).toBe(`${long} AAA BBB`);
    expect(a.hasRescueBanner() || b.hasRescueBanner()).toBe(false);
  });
});
