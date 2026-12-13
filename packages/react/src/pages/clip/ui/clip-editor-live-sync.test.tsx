// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { defined, docOneLine, HEAVY_TEST_TIMEOUT_MS } from "@copypaste/vitest-config";
import "../test/mock-clip-modules";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { sealBytes } from "#/entities/clip";
import { BROADCAST_MAX_BYTES } from "#/shared/config";
import { encodeChangesSince, encodeState, replaceText, seedClientId, seedDoc } from "#/shared/crdt";
import { toBase64 } from "#/shared/lib";
import { ClipEditor } from "./clip-editor";
import { BROADCAST_INTERVAL_MS, FIRST_BROADCAST_DELAY_MS } from "../model/text/live-text";
import {
  advance,
  broadcast,
  eventually,
  expectConverged,
  openTab,
  openTwoTabs,
  sentInPlain,
  sentText,
  setupClipEditorTests,
  pastTypingBroadcast,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { siteTells } from "../test/fake-api";
import { fakeOpen, fakeSeal, isFakeSealed, handOverKey } from "../test/fake-crypto";
import { sendAsDevice, serverAnnounce } from "../test/fake-realtime";
import {
  appendedElsewhere,
  savedElsewhere,
  serverText,
  serverContent,
} from "../test/fake-server-text";
import { ATTACHED_FILE, CLIP_PASSPHRASE, clipFixture, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { flushPending, pastLongestSaveRetry } from "../test/waits";

/**
 * Opens the clip on its channel and forges a "saved" announcement of the next version, with a
 * snapshot every doc holds all of.
 */
async function openAfterForgedSave() {
  const a = openTab();
  await eventually(() => expect(a.text()).toBe("hello"));
  await eventually(() => expect(world.members.size).toBe(1));
  const next = (world.clip?.version ?? 0) + 1;
  const holdsNothing = fakeSeal(Y.encodeSnapshotV2(Y.snapshot(new Y.Doc())), false);
  sendAsDevice({
    event: "saved",
    payload: { createdAt: CREATED_AT, version: next, encrypted: false, snapshot: holdsNothing },
  });
  await flushPending();
  return { a, next };
}

/** Text past what one Realtime message may carry, once encoded. */
const OVER_BROADCAST = "x".repeat(BROADCAST_MAX_BYTES + 10 * 1024);
/** A site whose text limit lets a text past a live-sync message be saved. */
const BROADCASTS_PAST_LIMIT = { ...TEST_SITE_LIMITS, maxTextBytes: 2 * BROADCAST_MAX_BYTES };

setupClipEditorTests();

/** When the default clip was created, as the fake world makes it. */
const CREATED_AT = clipFixture().createdAt;

describe("ClipEditor live sync", () => {
  it("shows what one device types on the other", async () => {
    const { a, b } = await openTwoTabs();
    a.type("hello from A");
    await expectConverged("hello from A", a, b);
  });

  it("sends typing soon after the first key, then at most every half second while it goes on", async () => {
    const { a, b } = await openTwoTabs();
    world.sent.length = 0;
    const typedSent = () => world.sent.filter((m) => m.event === "update").length;

    a.type("h");
    await advance(FIRST_BROADCAST_DELAY_MS - 1);
    expect(typedSent()).toBe(0);
    await advance(1);
    expect(typedSent()).toBe(1);

    // Two seconds of typing at ten keys a second: one each BROADCAST_INTERVAL_MS.
    const BETWEEN_KEYS_MS = 100;
    for (let i = 2; i <= 21; i++) {
      a.type("h".repeat(i));
      await advance(BETWEEN_KEYS_MS);
    }
    expect(typedSent()).toBe(1 + (20 * BETWEEN_KEYS_MS) / BROADCAST_INTERVAL_MS);
    await expectConverged("h".repeat(21), a, b);
  });

  it("counts the half second from when a broadcast starts, for a key typed as it goes out", async () => {
    const { a, b } = await openTwoTabs();
    world.sent.length = 0;
    const typedSent = () => world.sent.filter((m) => m.event === "update").length;

    a.type("h");
    await advance(FIRST_BROADCAST_DELAY_MS - 1);
    // The broadcast starts, and the next key comes before it is on its way.
    vi.advanceTimersByTime(1);
    expect(typedSent()).toBe(0);
    a.type("hh");
    await advance(FIRST_BROADCAST_DELAY_MS);
    expect(typedSent()).toBe(1);
    await advance(BROADCAST_INTERVAL_MS - FIRST_BROADCAST_DELAY_MS - 1);
    expect(typedSent()).toBe(1);
    await advance(1);
    expect(typedSent()).toBe(2);
    await expectConverged("hh", a, b);
  });

  it("ends with every device showing the saved text when two devices type at once", async () => {
    const { a, b } = await openTwoTabs();
    a.type("hello from A");
    b.type("hello from B");

    // One save may hold both devices' text: the other then has nothing left to save.
    const saved = await eventually(() => {
      const content = serverContent() ?? "";
      expect(content).toMatch(/from A/);
      expect(content).toMatch(/from B/);
      return content;
    });
    await expectConverged(saved, a, b);
  });

  it("keeps both devices' words when they type at once, whichever save answers first", async () => {
    world.slow = { marker: "from A", ms: 500 };
    const { a, b } = await openTwoTabs();
    a.type("hello from A");
    b.type("hello from B");

    await eventually(() => expect(serverContent()).toMatch(/^hello( from [AB]){2}$/));
    const merged = serverContent() ?? "";
    expect(merged).toContain(" from A");
    expect(merged).toContain(" from B");
    await expectConverged(merged, a, b);
  });

  it("undoes only this device's words, keeping what another typed since", async () => {
    const { a, b } = await openTwoTabs();
    a.type("hello from A");
    await expectConverged("hello from A", a, b);
    b.type("B: hello from A");
    await expectConverged("B: hello from A", a, b);
    a.undo();
    await expectConverged("B: hello", a, b);
  });

  it("merges a save whose typing it missed, keeping its own words", async () => {
    const { a, b } = await openTwoTabs();
    world.clip = savedElsewhere("elsewhere: hello");
    b.type("hello, from B");
    // The save's announcement names changes B doesn't hold, so B fetches and merges them.
    broadcast({
      event: "saved",
      payload: { createdAt: CREATED_AT, version: world.clip.version, encrypted: false },
    });
    await expectConverged("elsewhere: hello, from B", a, b);
  });

  it("doesn't roll other devices back to a save the user has typed past", async () => {
    world.slow = { marker: "hello 1", ms: 300 };
    const { a, b } = await openTwoTabs();
    a.type("hello 1");
    await eventually(() => expect(world.saves).toBe(1));
    a.type("hello 12"); // while "hello 1" is still saving
    await eventually(() => expect(b.text()).toBe("hello 12"));

    await eventually(() => expect(world.savesInFlight).toBe(0)); // "hello 1" has its response
    expect(world.saves).toBe(1);
    expect(b.text()).toBe("hello 12");
    await expectConverged("hello 12", a, b);
  });

  it("shows text another device sent while this one had edits it then undid", async () => {
    const { a, b } = await openTwoTabs();
    b.type("hello!");
    b.type("hello");
    // Let B's broadcast reach A before A starts typing, so only B drops a message.
    await pastTypingBroadcast();
    a.type("hello from A");

    await expectConverged("hello from A", a, b);
  });

  it("catches up on saves made before it joined the channel", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    const openGate = holdAt("joinGate");
    const b = openTab();
    await eventually(() => expect(b.text()).toBe("hello"));

    a.type("hello from A"); // B hasn't joined, so nothing is broadcast
    await eventually(() => expect(serverContent()).toBe("hello from A"));
    await openGate();

    await expectConverged("hello from A", a, b);
  });

  it("fetches a saved text too big to broadcast, sending none of it", async () => {
    siteTells(BROADCASTS_PAST_LIMIT);
    const { a, b } = await openTwoTabs();
    const big = OVER_BROADCAST;
    a.type(big);
    await expectConverged(big, a, b);
    expect(world.sent.filter((m) => m.event === "update")).toEqual([]);
  });

  it("announces a save with what it holds, sealed like the save", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a } = await openTwoTabs();
    a.type("hello, saved");
    await eventually(() => expect(serverContent()).toBe("enc:hello, saved"));
    const saved = world.announced.findLast((m) => m.event === "saved");
    if (saved?.event !== "saved" || saved.payload.update === undefined) {
      throw new Error("expected a saved announcement with the stored update");
    }
    expect(isFakeSealed(saved.payload.update)).toBe(true);
    const body = world.bodies.findLast((b) => b.update !== undefined);
    expect([body?.update, body?.snapshot].map((s) => isFakeSealed(s ?? ""))).toEqual([true, true]);
  });

  it("announces a burn-after-read clip's saves without what they hold", async () => {
    world.clip = clipFixture({ burnAfterRead: true, isOwner: true });
    const { a } = await openTwoTabs();
    a.type("hello, saved");
    await eventually(() => expect(serverContent()).toBe("hello, saved"));
    const saved = world.announced.filter((m) => m.event === "saved");
    expect(saved.length).toBeGreaterThan(0);
    for (const m of saved) {
      expect(m.payload).not.toHaveProperty("snapshot");
      expect(m.payload).not.toHaveProperty("update");
    }
  });

  it("never sends words typed into a doc replaced before they went out", async () => {
    const { a } = await openTwoTabs();
    a.type("hello, typed before"); // its broadcast waits a moment
    // Meanwhile the clip was deleted and made again: the text here is replaced by the new one.
    world.clip = clipFixture({ content: "theirs", createdAt: "2026-02-01T00:00:00.000Z" });
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.text()).toBe("theirs"));

    await pastTypingBroadcast();
    expect(sentText("typed before")).toBe(false);
  });

  it("shows a clip made again under the name within the millisecond the one shown was", async () => {
    const { a } = await openTwoTabs();
    // Postgres writes microseconds: the two clips' times differ only past the millisecond.
    world.clip = clipFixture({ content: "theirs", createdAt: "2026-01-01T00:00:00.000400Z" });
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.text()).toBe("theirs"));
  });

  it("sends nothing in plain typed while this tab turns encryption on", async () => {
    const { a } = await openTwoTabs();
    const answer = holdAt("settingGate");
    const encrypting = a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    a.type("hello, typed meanwhile");
    await pastSaveDebounce();
    const leaked = sentInPlain("typed meanwhile");
    await answer();
    await encrypting;

    await eventually(() => expect(serverContent()).toBe("enc:hello, typed meanwhile"));
    expect(leaked).toBe(false);
  });

  it("never sends in plain what was typed under a key, once another device decrypts the clip", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a, b } = await openTwoTabs();
    a.type("hello secret"); // its broadcast waits a moment
    await b.turnEncryptionOff();
    await eventually(() => expect(world.clip?.encrypted).toBe(false));

    await pastTypingBroadcast();
    expect(sentInPlain(" secret")).toBe(false);
  });

  it("never sends in plain what was typed under a key, once this tab decrypts the clip", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a, b } = await openTwoTabs();
    a.type("hello secret"); // its broadcast waits a moment
    await a.turnEncryptionOff();
    expect(world.clip?.encrypted).toBe(false);

    await pastTypingBroadcast();
    expect(sentInPlain(" secret")).toBe(false);
    // The decrypting save carried the text: the other tab loads it.
    await expectConverged("hello secret", a, b);
  });

  it("takes a clip deleted and created again under the name as new, saving on it", async () => {
    const RETRY_AFTER_MS = 60_000;
    // Both clips grew from the empty start every tab on an unused name shares.
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.type("the old clip");
    await eventually(() => expect(serverContent()).toBe("the old clip"));
    world.failSave = 503;
    world.failSaveRetryAfterMs = RETRY_AFTER_MS;
    a.type("the old clip, more");
    await eventually(() => expect(world.saveAttempts).toBe(2));
    world.failSave = null;

    world.clip = clipFixture({ content: "", createdAt: "2026-02-01T00:00:00.000Z", version: 0 });
    world.clip = savedElsewhere("brand new");
    broadcast({ event: "changed", payload: {} });

    await eventually(() => expect(a.text()).toBe("brand new"));
    expect(await a.copyRescued()).toBe("the old clip, more");
    a.type("brand new, edited");
    await advance(RETRY_AFTER_MS); // the server asked the failed save to wait
    await eventually(() => expect(serverContent()).toBe("brand new, edited"));
  });

  it("never saves over a clip made again under the name it missed, though at the same version", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = clipFixture({ content: "someone else's", createdAt: "2026-02-01T00:00:00.000Z" });

    a.type("hello, mine");
    await eventually(() => expect(a.text()).toBe("someone else's"));
    expect(await a.copyRescued()).toBe("hello, mine");
    expect(serverContent()).toBe("someone else's");
    // Nothing is left to save, so nothing claims a failed save.
    await pastSaveDebounce();
    expect(a.queryText(/Not saved/)).toBeNull();
  });

  it("never merges an announced append of another clip made under the name", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(1));
    const theirs = seedDoc("hello", "hello");
    const before = Y.encodeStateVector(theirs);
    replaceText(theirs, "hello, another clip's", "elsewhere");
    const update = fakeSeal(encodeChangesSince(theirs, before), false);
    const version = (world.clip?.version ?? 0) + 1;
    const createdAt = "2026-02-01T00:00:00.000Z";
    broadcast({ event: "saved", payload: { createdAt, version, encrypted: false, update } });
    await flushPending();
    expect(a.text()).toBe("hello");
  });

  it("hears no deletion, save or change a device forges on the clip's channel", async () => {
    const { a, b } = await openTwoTabs();
    const gets = world.gets;
    const holdsNothing = fakeSeal(Y.encodeSnapshotV2(Y.snapshot(new Y.Doc())), false);
    sendAsDevice({ event: "deleted", payload: {} });
    sendAsDevice({
      event: "saved",
      payload: { createdAt: CREATED_AT, version: 2, encrypted: false, snapshot: holdsNothing },
    });
    sendAsDevice({ event: "changed", payload: {} });
    await flushPending();
    expect(a.queryText(/deleted on another device/i)).toBeNull();
    expect(world.gets).toBe(gets);
    a.type("hello, still saved");
    await expectConverged("hello, still saved", a, b);
  });

  it("keeps co-editing after another device's deletion with no load and no refusal", async () => {
    world.clip = clipFixture({ state: fakeSeal(encodeState(seedDoc("hello", "hello")), false) });
    const { a, b } = await openTwoTabs();
    b.type("hello there");
    await expectConverged("hello there", a, b);
    const gets = world.gets;
    const [tried, saved] = [world.saveAttempts, world.saves];
    b.type("hello"); // a deletion: the whole text and state
    await expectConverged("hello", a, b);
    a.type("hello, mine");
    await expectConverged("hello, mine", a, b);
    b.type("hello, mine and theirs");
    await expectConverged("hello, mine and theirs", a, b);

    expect(world.gets).toBe(gets);
    // Every save sent committed: none was refused for being behind.
    expect(world.saveAttempts - tried).toBe(world.saves - saved);
    expect(world.caughtUp).toBe(0);
  });

  it("keeps saving after a device forges an announcement of a far later version", async () => {
    const { a, b } = await openTwoTabs();
    sendAsDevice({
      event: "saved",
      payload: { createdAt: CREATED_AT, version: 1e9, encrypted: false, snapshot: "AAA=" },
    });
    await flushPending();
    a.type("hello, still saved");
    await expectConverged("hello, still saved", a, b);
  });

  it("still saves words of its own that another device's announcement says it saved", async () => {
    const { a, b } = await openTwoTabs();
    world.failSave = 503;
    a.type("hello, mine");
    await eventually(() => expect(b.text()).toBe("hello, mine"));
    // A snapshot of everything the tab typed, as a device that heard it all could claim.
    const heard = seedDoc("hello", "hello");
    for (const m of world.sent) {
      if (m.event === "update") Y.applyUpdateV2(heard, fakeOpen(m.payload.update, false));
    }
    const claimed = fakeSeal(Y.encodeSnapshotV2(Y.snapshot(heard)), false);
    // That device saves the whole text without them, and the server passes its claim on.
    world.clip = savedElsewhere("hello");
    broadcast({
      event: "saved",
      payload: {
        createdAt: CREATED_AT,
        version: world.clip.version,
        encrypted: false,
        snapshot: claimed,
      },
    });
    await flushPending();
    world.failSave = null;

    await expectConverged("hello, mine", a, b);
  });

  it("fetches a save at the version a forged announcement claimed", async () => {
    const { a, next } = await openAfterForgedSave();
    // A paste too large to broadcast: only its save's announcement reaches the channel.
    appendedElsewhere("hello, pasted");
    broadcast({
      event: "saved",
      payload: { createdAt: CREATED_AT, version: next, encrypted: false },
    });

    await eventually(() => expect(a.text()).toBe("hello, pasted"));
  });

  it("merges a save it never heard of on its next append, despite a forged announcement", async () => {
    const { a } = await openAfterForgedSave();
    appendedElsewhere("hello, pasted"); // its announcement never arrives
    a.type("hello!");

    await eventually(() => expect(world.saves).toBe(1));
    await eventually(() => expect(a.text()).toContain("pasted"));
    expect(a.text()).toBe(serverText());
  });

  it("never saves its whole text over a save it lacks, despite a forged announcement", async () => {
    const { a } = await openAfterForgedSave();
    appendedElsewhere("hello, pasted"); // its announcement never arrives
    a.type("hell"); // a deletion: the whole text goes

    await eventually(() => expect(a.text()).toBe("hell, pasted"));
    await eventually(() => expect(serverText()).toBe("hell, pasted"));
  });

  it("saves a deletion at once over the version the server announced another device's save at", async () => {
    const { a, b } = await openTwoTabs();
    b.type("hello from B");
    await expectConverged("hello from B", a, b);
    const { saves, saveAttempts } = world;
    // A deletion: the whole text goes, over the version the announcement moved A to.
    a.type("hello");

    await expectConverged("hello", a, b);
    expect(world.saves - saves).toBe(1);
    expect(world.saveAttempts - saveAttempts).toBe(1);
  });

  it("saves unrefused after a fetch read before a peer's announced save lands", async () => {
    const { a, b } = await openTwoTabs();
    const answerOld = holdAt("getGate");
    world.clip = { ...clipFixture(), files: [ATTACHED_FILE], version: 2 }; // attached elsewhere
    broadcast({ event: "changed", payload: {} }); // both tabs fetch the clip as it is now
    await eventually(() => expect(world.gets).toBe(6));
    world.getGate = null;

    b.type("hello from B"); // A merges the typing, then holds all B's save announces
    await eventually(() => expect(serverContent()).toBe("hello from B"));
    await eventually(() => expect(a.text()).toBe("hello from B"));
    await flushPending();
    await answerOld(); // the fetches read before B saved get their responses now
    await a.findText(/notes\.txt/);

    a.type("hello from B, and A");
    await expectConverged("hello from B, and A", a, b);
    expect(world.saveAttempts).toBe(world.saves);
  });

  it("ignores older saves, and typing that grew from another seed", async () => {
    const { a, b } = await openTwoTabs();
    a.type("hello from A");
    await expectConverged("hello from A", a, b);

    const gets = world.gets;
    const foreign = seedDoc("from another seed", "another seed");
    broadcast(
      { event: "saved", payload: { createdAt: CREATED_AT, version: 1, encrypted: false } },
      {
        event: "update",
        payload: {
          update: toBase64(Y.encodeStateAsUpdateV2(foreign)),
          root: seedClientId("another seed"),
          encrypted: false,
        },
      },
    );
    await flushPending();
    expect(world.gets).toBe(gets);
    expect(a.text()).toBe("hello from A");
    expect(b.text()).toBe("hello from A");
  });

  it("merges what two devices type into an encrypted clip, sending none of it in plain", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a, b } = await openTwoTabs();
    a.type("A: hello");
    b.type("hello :B");

    await eventually(() => expect(serverContent()).toBe("enc:A: hello :B"));
    await eventually(() => expect([a.text(), b.text()]).toEqual(["A: hello :B", "A: hello :B"]));
    const plainUpdates = world.sent.filter((m) => m.event === "update" && !m.payload.encrypted);
    expect(plainUpdates).toEqual([]);
    expect([sentText("A: "), sentText(" :B")]).toEqual([true, true]);
    expect([sentInPlain("A: "), sentInPlain(" :B")]).toEqual([false, false]);
  });

  it("opens what another device types into an encrypted clip as it hears it, before it saves", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a, b } = await openTwoTabs();
    world.failSave = 503;
    a.type("hello, typed");

    await eventually(() => expect(b.text()).toBe("hello, typed"));
    expect(serverContent()).toBe("enc:hello");
  });

  it("merges an announced append to an encrypted clip, sealed as the doc's, loading nothing", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(1));
    const gets = world.gets;
    const theirs = seedDoc("hello", "enc:hello");
    const before = Y.encodeStateVector(theirs);
    replaceText(theirs, "hello, announced", "elsewhere");
    const under = { key: defined(world.handedOver ?? undefined).key, keyId: "keyidkeyidkeyid0" };
    const update = await sealBytes(under, "doc", encodeChangesSince(theirs, before));
    const version = defined(world.clip).version + 1;
    broadcast({
      event: "saved",
      payload: { createdAt: CREATED_AT, version, encrypted: true, update },
    });

    await eventually(() => expect(a.text()).toBe("hello, announced"));
    expect(world.gets).toBe(gets);
  });

  it("joins the clip's channel again once it turns plain while locked out, hearing its saves", async () => {
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await a.findText(/this clip is encrypted/i);
    // Locked out: its notices alone.
    await eventually(() => expect(world.eventListeners.size).toBe(1));
    const encrypted = world.clip;
    // Its creator turned encryption off on another device.
    world.clip = clipFixture({ content: "plain now", version: 2 });
    serverAnnounce({ event: "changed", payload: {} }, encrypted);
    await eventually(() => expect(a.text()).toBe("plain now"));
    await eventually(() => expect([world.members.size, world.eventListeners.size]).toEqual([1, 0]));
    await flushPending();

    world.clip = savedElsewhere("saved later");
    serverAnnounce({
      event: "saved",
      payload: { createdAt: CREATED_AT, version: world.clip.version, encrypted: false },
    });
    await eventually(() => expect(a.text()).toBe("saved later"));
  });

  it("joins the channel of an encrypted clip once unlocked, with a grant for its key", async () => {
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await a.findText(/this clip is encrypted/i);
    // Asked for proving no key: the clip's channel admits none.
    await eventually(() => expect(world.eventListeners.size).toBe(1));
    expect([world.connects, world.members.size]).toEqual([1, 0]);

    await a.unlock(CLIP_PASSPHRASE);
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(1));
    expect([world.connects, world.eventListeners.size]).toEqual([2, 0]);
  });

  it("refetches a save too big to send while waiting for the passphrase", async () => {
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    render(<ClipEditor slug="my-clip" />); // no remembered key: locked
    // On the events channel alone, proving no key.
    await eventually(() => expect(world.eventListeners.size).toBe(1));
    await eventually(() => expect(world.gets).toBe(2)); // the load and the catch-up on join

    broadcast({ event: "saved", payload: { createdAt: CREATED_AT, version: 2, encrypted: true } });
    await eventually(() => expect(world.gets).toBe(3));
  });

  it.each([404, 413])(
    "keeps this device's text when its save fails (%i) and another device saved",
    async (status) => {
      const { b } = await openTwoTabs();
      world.failSave = status;
      b.type("mine, unsaved");
      broadcast({
        event: "saved",
        payload: { createdAt: CREATED_AT, version: 5, encrypted: false },
      });

      await eventually(() => expect(world.saveAttempts).toBe(1));
      await pastLongestSaveRetry(); // the refusal is final
      expect(world.saveAttempts).toBe(1);
      expect(b.text()).toBe("mine, unsaved");
    },
  );

  // Three texts past BROADCAST_MAX_BYTES typed into the editor: under the full suite's load they
  // take seconds.
  it(
    "brings the other devices to the text the user went back to while a save ran",
    { timeout: HEAVY_TEST_TIMEOUT_MS },
    async () => {
      siteTells(BROADCASTS_PAST_LIMIT);
      const big = "BIG" + OVER_BROADCAST;
      world.slow = { marker: "BIG", ms: 300 };
      const { a, b } = await openTwoTabs();
      a.type(big);
      await eventually(() => expect(world.saves).toBe(1));
      a.type(big + "!"); // while the save is in flight
      await eventually(() => expect(world.savesInFlight).toBe(0)); // the edit still waits
      a.type(big); // undone: the next save has nothing to write

      await expectConverged(big, a, b);
    },
  );

  it("shows a clip another device creates while this one waits on the unused name", async () => {
    world.clip = null;
    const a = openTab();
    const b = openTab();
    await eventually(() => expect(world.members.size).toBe(2));

    a.type("first words");
    await expectConverged("first words", a, b);
  });

  it("never sends typing in plain once the clip was encrypted elsewhere", async () => {
    const { a } = await openTwoTabs();
    a.type("plain words"); // the typing broadcast waits a moment
    world.clip = clipFixture({
      encrypted: true,
      keyId: "theirkeyidtheirk",
      content: "enc:x",
      version: 9,
    });
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip is encrypted/i);

    await pastTypingBroadcast();
    expect(sentText("plain words")).toBe(false);
  });

  it("never sends a burn-after-read clip's text over the channel", async () => {
    world.clip = clipFixture({ burnAfterRead: true });
    const { a, b } = await openTwoTabs();

    a.type("secret words");
    await expectConverged("secret words", a, b);
    expect(sentText("secret words")).toBe(false);
  });
});

describe("the live sync doc on broadcasting typed changes", () => {
  it("states how often typed changes go out", () => {
    const first = FIRST_BROADCAST_DELAY_MS / 1_000;
    const every = BROADCAST_INTERVAL_MS / 1_000;
    expect(docOneLine("docs/architecture/live-sync.md")).toContain(
      `broadcast ${first} s after a pause and then at most every ${every} s`,
    );
  });
});
