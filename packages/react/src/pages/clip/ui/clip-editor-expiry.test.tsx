// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import "../test/mock-clip-modules";
import { act, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { formatExpiry } from "./panel/expiry";
import {
  advance,
  broadcast,
  eventually,
  openTab,
  setupUser,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { handOverKey } from "../test/fake-crypto";
import { appendedElsewhere, savedElsewhere, serverText } from "../test/fake-server-text";
import { clipFixture, world, storedClip } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { flushPending, pastResend } from "../test/waits";

setupClipEditorTests();

describe("ClipEditor expiry", () => {
  const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

  async function openWithExpiry() {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    return a;
  }

  it("goes over another page of the tab's answered change, its own clip not showing it yet", async () => {
    const a = await openWithExpiry();
    const again = openTab(); // the same tab, as after a language switch
    await eventually(() => expect(again.text()).toBe("hello"));
    world.announcementsLost = true; // only the tab itself tells its pages
    // The other page's queue is held: its text save landed, its answer on its way.
    const answerSave = holdMarked("slow", "held words");
    again.type("held words");
    await eventually(() => expect(world.savesInFlight).toBe(1));
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    await again.addTime("+1h"); // waiting its page's turn, behind the save
    // Answered now: that page takes the answer only after its change, in its turn.
    act(() => defined(world.expiryRequests[0]).answer(inHours(2)));
    await flushPending();
    await answerSave();
    await eventually(() => expect(world.expiryRequests).toHaveLength(2));
    expect(world.expiryRequests.map((r) => r.base)).toEqual([0, 1]);
    expect(again.queryText(/changed on another device/i)).toBeNull();
  });

  it("shows on another page of the tab the expiry this one was answered, though no announcement comes", async () => {
    const a = await openWithExpiry();
    const again = openTab(); // the same tab, as after a language switch
    await eventually(() => expect(again.text()).toBe("hello"));
    world.announcementsLost = true;
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => defined(world.expiryRequests[0]).answer(inHours(2)));
    await eventually(async () =>
      expect(await again.expiryShown()).toBe(`Expires at ${formatExpiry(inHours(2), "en")}`),
    );
  });

  it("shows on another page of the tab an expiry change still on its way", async () => {
    const a = await openWithExpiry();
    const original = await a.expiryShown();
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    const guess = await a.expiryShown();
    expect(guess).not.toBe(original);
    a.close(); // a language switch: the change goes on
    const again = openTab();
    await eventually(() => expect(again.text()).toBe("hello"));
    expect(await again.expiryShown()).toBe(guess);
    act(() => defined(world.expiryRequests[0]).refuse(409));
    await eventually(async () => expect(await again.expiryShown()).toBe(original));
    await again.findText(MESSAGES.en.api.failed(409));
  });

  it("shows another page's change on its way only over the clip it was chosen for", async () => {
    const old = await openWithExpiry();
    const before = await old.expiryShown();
    world.announcementsLost = true;
    world.clip = clipFixture({ content: "made again", createdAt: "2026-02-01T00:00:00.000Z" });
    const fresh = openTab(); // the same tab, showing the clip made again
    await eventually(() => expect(fresh.text()).toBe("made again"));
    await fresh.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    expect(await fresh.expiryShown()).not.toBe(before);
    expect(old.text()).toBe("hello");
    expect(await old.expiryShown()).toBe(before);
  });

  it("loads, rather than take as its own, another page's answer for a clip made again since", async () => {
    const old = await openWithExpiry();
    world.announcementsLost = true;
    world.clip = clipFixture({ content: "made again", createdAt: "2026-02-01T00:00:00.000Z" });
    const fresh = openTab(); // the same tab, showing the clip made again
    await eventually(() => expect(fresh.text()).toBe("made again"));
    await fresh.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    const answerLoads = holdAt("getGate");
    act(() => defined(world.expiryRequests[0]).answer(inHours(2)));
    await flushPending();
    // Never the old text under the new clip's expiry: the other page loads the clip instead.
    expect(old.text()).toBe("hello");
    expect(await old.expiryShown()).not.toBe(`Expires at ${formatExpiry(inHours(2), "en")}`);
    await answerLoads();
    await eventually(() => expect(old.text()).toBe("made again"));
  });

  it("sends expiry changes one at a time, in the order they were chosen", async () => {
    const a = await openWithExpiry();
    await a.addTime("+1h");
    await a.addTime("+1h");
    await flushPending();
    expect(world.expiryRequests).toHaveLength(1);

    act(() => defined(world.expiryRequests[0]).answer(inHours(2)));
    await eventually(() => expect(world.expiryRequests).toHaveLength(2));
    act(() => defined(world.expiryRequests[1]).answer(inHours(3)));
    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(inHours(3), "en")}`),
    );
  });

  it("sends each change over the expiry's version the server last answered", async () => {
    const a = await openWithExpiry();
    await a.addTime("+1h");
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => defined(world.expiryRequests[0]).answer(inHours(2)));
    await eventually(() => expect(world.expiryRequests).toHaveLength(2));
    expect(world.expiryRequests.map((r) => r.base)).toEqual([0, 1]);
  });

  it("sends a change whose answer was lost again, then the next over the version it moved to", async () => {
    const a = await openWithExpiry();
    await a.addTime("+1h");
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => defined(world.expiryRequests[0]).loseAnswer(inHours(2)));
    // Sent again, the server answers it as it was carried out; only then the next goes.
    await pastResend(0);
    await eventually(() => expect(world.expiryRequests).toHaveLength(2));
    expect(world.expiryRequests.map((r) => r.base)).toEqual([0, 1]);
    act(() => defined(world.expiryRequests[1]).answer(inHours(3)));
    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(inHours(3), "en")}`),
    );
    expect(world.clip?.expiryVersion).toBe(2);
    expect(a.queryText(/changed on another device/i)).toBeNull();
  });

  it("says another device changed the expiry when a change is chosen over an older one", async () => {
    const a = await openWithExpiry();
    const clip = storedClip();
    const theirs = inHours(6);
    world.clip = { ...clip, expiresAt: theirs, expiryVersion: 1, version: clip.version + 1 };
    await a.addTime("+1h");
    await a.findText(/changed on another device/i);
    expect(world.expiryRequests).toHaveLength(0);
    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(theirs, "en")}`),
    );
  });

  it("goes back to the first expiry when every change is refused", async () => {
    const a = await openWithExpiry();
    const original = world.clip?.expiresAt ?? "";
    await a.addTime("+1h");
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => defined(world.expiryRequests[0]).refuse(409));
    // The newer change still waits, so its guess stays on screen meanwhile.
    await eventually(() => expect(world.expiryRequests).toHaveLength(2));
    expect(await a.expiryShown()).not.toBe(`Expires at ${formatExpiry(original, "en")}`);

    act(() => defined(world.expiryRequests[1]).refuse(409));
    await flushPending();
    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(original, "en")}`);
  });

  it("falls back to the expiry the server last confirmed when a later change is refused", async () => {
    const a = await openWithExpiry();
    await a.addTime("+1h");
    await a.addTime("+1h"); // chosen before the first answer arrives
    await eventually(() => expect(world.expiryRequests.length).toBeGreaterThan(0));
    const confirmed = inHours(5); // the server's own answer, unlike either guess
    act(() => defined(world.expiryRequests[0]).answer(confirmed));
    await eventually(() => expect(world.expiryRequests).toHaveLength(2));
    act(() => defined(world.expiryRequests[1]).refuse(409));

    await a.findText(MESSAGES.en.api.failed(409));
    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(confirmed, "en")}`);
  });

  it("ignores a load read before an expiry change that answers after it", async () => {
    const a = await openWithExpiry();
    await eventually(() => expect(world.members.size).toBe(1));
    const answerOld = holdAt("getGate");
    broadcast({ event: "changed", payload: {} }); // a load starts, seeing the old expiry
    await eventually(() => expect(world.gets).toBeGreaterThan(2));

    const extended = inHours(3);
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => defined(world.expiryRequests[0]).answer(extended));
    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(extended, "en")}`),
    );
    world.getGate = new Promise(() => {}); // the next load never answers
    await answerOld();
    await flushPending();

    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(extended, "en")}`);
  });

  it("keeps showing a pending change's expiry when a load lands meanwhile", async () => {
    const a = await openWithExpiry();
    await eventually(() => expect(world.members.size).toBe(1));
    const original = world.clip?.expiresAt ?? "";
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    const gets = world.gets;
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(world.gets).toBeGreaterThan(gets));
    await flushPending();

    const guess = new Date(Date.parse(original) + 60 * 60_000).toISOString();
    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(guess, "en")}`);
  });

  it("saves the text whole over its own expiry change without a refusal to merge", async () => {
    const a = await openWithExpiry();
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => defined(world.expiryRequests[0]).answer(inHours(3)));
    await flushPending();
    const gets = world.gets;
    a.type("hel"); // a deletion: saved whole, over the version this tab holds

    await eventually(() => expect(serverText()).toBe("hel"));
    expect(world.gets).toBe(gets);
  });

  it("keeps another device's words when an expiry answer lands while locked, then unlocked", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, salt: "saltsaltsaltsalt", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    world.clip = { ...savedElsewhere("hello"), salt: "salt2salt2salt22" };
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip is encrypted/i);
    appendedElsewhere("hello, theirs"); // while this tab is locked
    world.announcementsLost = true; // the answer alone tells this tab of a newer clip
    act(() => defined(world.expiryRequests[0]).answer(inHours(3)));
    await flushPending();

    await setupUser().type(within(document.body).getByLabelText("Passphrase"), "new{Enter}");
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("hello, mine");
    const merged = /^hello(, mine, theirs|, theirs, mine)$/;
    await eventually(() => expect(serverText()).toMatch(merged));
    await eventually(() => expect(a.text()).toBe(serverText()));
  });

  it("shows the expiry another device set once this tab's change is refused", async () => {
    const a = await openWithExpiry();
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    const clip = world.clip;
    if (!clip) throw new Error("The clip should exist");
    const theirs = inHours(6);
    world.clip = { ...clip, expiresAt: theirs, version: clip.version + 1 };
    act(() => defined(world.expiryRequests[0]).refuse(409));

    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(theirs, "en")}`),
    );
  });
});

describe("ClipEditor expiry checks", () => {
  /** How long the clips these tests open have left. */
  const COUNTDOWN_MS = 1_000;
  /** When a clip opened now ends. */
  const endsSoon = () => new Date(Date.now() + COUNTDOWN_MS).toISOString();
  /** Lets the countdown of a clip opened since `endsSoon` end, and its check start. */
  const pastCountdown = () => advance(COUNTDOWN_MS);

  it("keeps editing when the countdown ends but the server has the clip for longer", async () => {
    world.clip = clipFixture({ expiresAt: endsSoon() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // Extended on another device whose news never arrived (or this clock runs fast).
    world.clip = { ...world.clip, expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() };
    await pastCountdown();

    expect(a.queryText(/has expired/i)).toBeNull();
    a.type("still saving");
    await eventually(() => expect(storedClip().content).toBe("still saving"));
  });

  it("ignores a load read before the countdown's check found the clip extended", async () => {
    world.clip = clipFixture({ expiresAt: endsSoon() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(1));
    const answerOld = holdAt("getGate");
    broadcast({ event: "changed", payload: {} }); // a load starts, seeing the old expiry
    await eventually(() => expect(world.gets).toBeGreaterThan(2));
    world.getGate = null;
    const extended = new Date(Date.now() + 60 * 60_000).toISOString();
    world.clip = { ...world.clip, expiresAt: extended, version: world.clip.version + 1 };
    await pastCountdown();
    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(extended, "en")}`),
    );

    await answerOld();
    await flushPending();
    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(extended, "en")}`);
  });

  it("shows the clip made again under the name that the countdown's check finds", async () => {
    world.clip = clipFixture({ expiresAt: endsSoon() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = {
      ...savedElsewhere("made again"),
      createdAt: "2026-02-01T00:00:00.000Z",
      expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    };
    await pastCountdown();

    await eventually(() => expect(a.text()).toBe("made again"));
  });

  it("ignores a countdown's check read before a load took a newer expiry", async () => {
    world.clip = clipFixture({ expiresAt: endsSoon() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(1));
    const answerOld = holdAt("getGate");
    const gets = world.gets;
    await pastCountdown(); // its check reads the old expiry
    await eventually(() => expect(world.gets).toBeGreaterThan(gets));
    world.getGate = null;
    const extended = new Date(Date.now() + 60 * 60_000).toISOString();
    world.clip = { ...world.clip, expiresAt: extended, version: world.clip.version + 1 };
    broadcast({ event: "changed", payload: {} });
    await eventually(async () =>
      expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(extended, "en")}`),
    );

    await answerOld();
    await flushPending();
    expect(await a.expiryShown()).toBe(`Expires at ${formatExpiry(extended, "en")}`);
  });

  it("shows the clip sealed since, which the countdown's check finds", async () => {
    const expiresAt = endsSoon();
    world.clip = clipFixture({ expiresAt, isOwner: false });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = { ...storedClip(), burnAfterRead: true }; // turned on by its creator
    await pastCountdown();

    await a.findText(/reveal clip/i);
  });
});
