// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { formatExpiry } from "./panel/expiry";
import { eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { clipFixture, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { flushPending, pastResend } from "../test/waits";

setupClipEditorTests();

async function openAsCreator() {
  const a = openTab();
  await eventually(() => expect(a.text()).toBe("hello"));
  return a;
}

describe("ClipEditor lifetime, as its creator picks it", () => {
  it("gives a clip kept while in use the lifetime picked, counted from now", async () => {
    world.clip = clipFixture({ expiresAt: null, keptDays: 3 });
    const a = await openAsCreator();
    expect(a.showsKept()).toBe(true);
    await a.pickLifetime("2 hours");
    const expiresAt = new Date(Date.now() + 120 * 60_000).toISOString();
    await eventually(() => expect(world.clip?.expiresAt).toBe(expiresAt));
    expect(world.clip?.expiryVersion).toBe(1);
    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(expiresAt, "en")}`),
    );
    expect(a.showsKept()).toBe(false);
    expect(a.offersTimeToAdd()).toBe(true);
  });

  it("keeps a clip that expires while in use, which then takes no time added", async () => {
    const a = await openAsCreator();
    expect(a.offersTimeToAdd()).toBe(true);
    await a.keepWhileUsed();
    await eventually(() => expect(world.clip?.expiresAt).toBeNull());
    await eventually(() => expect(a.showsKept()).toBe(true));
    expect(a.offersTimeToAdd()).toBe(false);
  });

  it("words a lifetime the site no longer offers, showing the expiry as it was", async () => {
    const a = await openAsCreator();
    const before = await a.expiryShown();
    world.siteLimits = { ...world.siteLimits, lifetimes: [30, null], defaultLifetime: 30 };
    await a.pickLifetime("2 hours");
    await a.findText(MESSAGES.en.api.refusals.lifetimeNotOffered);
    expect(world.clip?.expiryVersion).toBe(0);
    await eventually(async () => expect(await a.expiryShown()).toBe(before));
  });
});

describe("ClipEditor lifetime on its way", () => {
  it("shows the lifetime picked before the server answers, then as it answers", async () => {
    world.clip = clipFixture({ expiresAt: null, keptDays: 3 });
    const a = await openAsCreator();
    const answer = holdAt("lifetimeGate");
    await a.pickLifetime("30 minutes");
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(expiresAt, "en")}`);
    expect(world.clip?.expiresAt).toBeNull();
    await answer();
    await eventually(() => expect(world.clip?.expiresAt).toBe(expiresAt));
    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(expiresAt, "en")}`);
  });

  it("goes again under the same key, landing once, when the answer is lost", async () => {
    const a = await openAsCreator();
    world.loseNextAnswer = true;
    await a.keepWhileUsed();
    await eventually(() => expect(world.lifetimeRequests).toHaveLength(1));
    await pastResend(1);
    await flushPending();
    const [first, again] = world.lifetimeRequests;
    expect(world.lifetimeRequests).toHaveLength(2);
    expect(again).toBe(first);
    expect(world.clip?.expiresAt).toBeNull();
    expect(world.clip?.expiryVersion).toBe(1);
    expect(a.queryText(/changed on another device/i)).toBeNull();
    expect(a.showsKept()).toBe(true);
  });
});

describe("ClipEditor lifetime across two pages of one tab", () => {
  it("shows on the other page the lifetime picked, though no announcement comes", async () => {
    world.clip = clipFixture({ expiresAt: null, keptDays: 3 });
    const a = await openAsCreator();
    const again = openTab(); // the same tab, as after a language switch
    await eventually(() => expect(again.text()).toBe("hello"));
    world.announcementsLost = true; // only the tab itself tells its pages
    await a.pickLifetime("30 minutes");
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    await eventually(async () =>
      expect(await again.expiryShown()).toBe(`Expires at ${formatExpiry(expiresAt, "en")}`),
    );
    expect(again.showsKept()).toBe(false);
  });
});
