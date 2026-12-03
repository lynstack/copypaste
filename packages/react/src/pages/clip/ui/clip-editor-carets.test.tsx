// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BROADCAST_INTERVAL_MS } from "../model/text/live-text";
import {
  advance,
  broadcast,
  eventually,
  openTab,
  openTwoTabs,
  setupClipEditorTests,
  pastTypingBroadcast,
} from "../test/clip-editor-tabs";
import { isFakeSealed, handOverKey, inAnotherTab } from "../test/fake-crypto";
import { clipFixture, world } from "../test/fake-world";
import { flushPending } from "../test/waits";

setupClipEditorTests();

const cursorMessages = () => world.sent.filter((m) => m.event === "cursor");
const wanted = () => world.sent.filter((m) => m.event === "cursors-wanted");

describe("ClipEditor carets", () => {
  it("shows where another device's caret is, named as its device", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(2, 2);
    await eventually(() => expect(b.carets()).toEqual([{ label: "Test browser", at: 2 }]));
    expect(a.carets()).toEqual([]);
  });

  it("shows another device's selection", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(1, 4);
    await eventually(() => expect(b.peerSelection()).toBe("ell"));
    expect(b.carets()).toEqual([{ label: "Test browser", at: 4 }]);
  });

  it("keeps another device's caret beside the same words as either device types", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(5, 5);
    await eventually(() => expect(b.carets()).toMatchObject([{ at: 5 }]));

    b.type(">> hello");
    expect(b.carets()).toMatchObject([{ at: 8 }]);
    await eventually(() => expect(a.text()).toBe(">> hello"));

    a.type(">> hello world");
    await eventually(() => expect(b.text()).toBe(">> hello world"));
    await eventually(() => expect(b.carets()).toMatchObject([{ at: 14 }]));
  });

  it("sends the caret with the typing it follows, not on its own", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    await pastTypingBroadcast();
    world.sent.length = 0;

    a.type("hello!");
    a.select(6, 6);
    await eventually(() => expect(b.carets()).toMatchObject([{ at: 6 }]));
    expect(cursorMessages()).toEqual([]);
    expect(world.sent.filter((m) => m.event === "update" && m.payload.cursor)).not.toEqual([]);
  });

  it("sends a caret moved without typing at most every half second", async () => {
    const BETWEEN_KEYS_MS = 100;
    // One each BROADCAST_INTERVAL_MS, the first soon after the caret first moves.
    const SENT_IN_TWO_SECONDS = (20 * BETWEEN_KEYS_MS) / BROADCAST_INTERVAL_MS;
    const { a, b } = await openTwoTabs();
    a.focus();
    await pastTypingBroadcast();
    world.sent.length = 0;

    // Two seconds of arrow keys at ten a second.
    for (let i = 0; i < 20; i++) {
      a.select(i % 6, i % 6);
      await advance(BETWEEN_KEYS_MS);
    }
    expect(cursorMessages()).toHaveLength(SENT_IN_TWO_SECONDS);
    await eventually(() => expect(b.carets()).toMatchObject([{ at: 19 % 6 }]));
  });

  it("takes the caret away when focus leaves the editor", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(3, 3);
    await eventually(() => expect(b.carets()).toHaveLength(1));
    a.blur();
    await eventually(() => expect(b.carets()).toEqual([]));
  });

  it("takes a device's caret away when it leaves the clip", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(3, 3);
    await eventually(() => expect(b.carets()).toHaveLength(1));
    a.close();
    await eventually(() => expect(b.carets()).toEqual([]));
  });

  it("tells a device that joins where the carets already are", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(3, 3);
    await eventually(() => expect(b.carets()).toHaveLength(1));
    b.close();

    const c = openTab();
    await eventually(() => expect(c.text()).toBe("hello"));
    await eventually(() => expect(c.carets()).toMatchObject([{ at: 3 }]));
  });

  it("survives a caret no position of its text matches, and ignores one from off the channel", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(3, 3);
    await eventually(() => expect(b.carets()).toHaveLength(1));
    const sent = world.sent.find((m) => m.event === "cursor");
    if (sent?.event !== "cursor") throw new Error("No caret sent");
    const { from, root } = sent.payload;

    // A position of a kind Yjs can't resolve, sent under A's key.
    broadcast({ event: "cursor", payload: { from, cursor: "AAEDAw==", root, encrypted: false } });
    broadcast({ event: "cursor", payload: { ...sent.payload, from: "stranger" } });
    await flushPending();
    expect(b.carets()).toMatchObject([{ at: 3 }]);
    b.type("hello there");
    await eventually(() => expect(a.text()).toBe("hello there"));
  });

  it("shows the caret again in the text that replaced the one it was in", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(3, 3);
    await eventually(() => expect(b.carets()).toHaveLength(1));

    // Saved without its CRDT state, as past its cap: every device reseeds.
    world.clip = clipFixture({ content: "a new start", version: (world.clip?.version ?? 1) + 1 });
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(b.text()).toBe("a new start"));
    await eventually(() => expect(a.text()).toBe("a new start"));
    a.select(7, 7);
    await eventually(() => expect(b.carets()).toMatchObject([{ at: 7 }]));
  });

  it("sends its caret again, without moving it, once its text is replaced", async () => {
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(3, 3);
    await eventually(() => expect(b.carets()).toHaveLength(1));
    world.sent.length = 0;

    world.clip = clipFixture({ content: "a new start", version: (world.clip?.version ?? 1) + 1 });
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.text()).toBe("a new start"));
    await eventually(() => expect(world.sent.filter((m) => m.event === "cursor")).toHaveLength(1));
  });

  it("asks where the other carets are once its text unlocks", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.handedOver = null;
    const b = inAnotherTab(openTab);
    await b.findText(/enter the passphrase/i);
    await eventually(() => expect(world.members.size).toBe(2));
    expect(wanted()).toEqual([]);

    await b.unlock("s3cret");
    await eventually(() => expect(b.text()).toBe("hello"));
    // Asked once it joins the clip's channel again with the key, after its text shows.
    await eventually(() => expect(wanted()).toHaveLength(1));
    await flushPending();
    expect(wanted()).toHaveLength(1);
  });

  it("asks where the other carets are once its text alone is replaced", async () => {
    const { b } = await openTwoTabs();
    world.sent.length = 0;

    // Saved without its CRDT state, as past its cap, and announced to B alone: B reseeds.
    world.clip = clipFixture({ content: "a new start", version: (world.clip?.version ?? 1) + 1 });
    const [, memberB] = [...world.members];
    act(() => memberB?.onMessage({ event: "changed", payload: {} }));
    await eventually(() => expect(b.text()).toBe("a new start"));
    expect(wanted()).toHaveLength(1);
  });

  it("sends its caret again, without moving it, when another device asks", async () => {
    const { a } = await openTwoTabs();
    a.focus();
    a.select(3, 3);
    await pastTypingBroadcast();
    world.sent.length = 0;

    broadcast({ event: "cursors-wanted", payload: {} });
    await eventually(() => expect(cursorMessages()).toHaveLength(1));
    expect(cursorMessages()[0]?.payload.cursor).not.toBeNull();
  });

  it("seals the caret of an encrypted clip", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(2, 2);
    await eventually(() => expect(b.carets()).toMatchObject([{ at: 2 }]));
    const sent = cursorMessages();
    expect(sent).not.toEqual([]);
    for (const m of sent) {
      expect(m.payload.encrypted).toBe(true);
      expect(isFakeSealed(m.payload.cursor ?? "")).toBe(true);
    }
  });

  it("never sends the caret of a burn-after-read clip, nor refetches for one", async () => {
    world.clip = clipFixture({ burnAfterRead: true });
    const { a, b } = await openTwoTabs();
    a.focus();
    a.select(2, 2);
    await pastTypingBroadcast();
    expect(cursorMessages()).toEqual([]);

    const gets = world.gets;
    broadcast({
      event: "cursor",
      payload: { from: "someone", cursor: null, root: 0, encrypted: false },
    });
    await flushPending();
    expect(world.gets).toBe(gets);
    expect(b.carets()).toEqual([]);
  });
});
