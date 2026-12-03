// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { backoffDelay } from "#/shared/lib";
import { RETRY_BACKOFF } from "../model/text/autosave";
import {
  advance,
  broadcast,
  eventually,
  expectConverged,
  openTab,
  openTwoTabs,
  setupClipEditorTests,
  setupUser,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { fakeSeal, handOverKey, fakeOpen } from "../test/fake-crypto";
import { savedElsewhere, serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { flushPending, pastLongestSaveRetry } from "../test/waits";

setupClipEditorTests();

/** When the default clip was created, as the fake world makes it. */
const CREATED_AT = clipFixture().createdAt;

describe("ClipEditor saving", () => {
  it("saves words deleted, though a deletion adds nothing", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("hel");
    await eventually(() => expect(serverContent()).toBe("hel"));
  });

  it("appends over the version it merged, merging what another device appended meanwhile", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const gets = world.gets;
    world.savedFirst = ["hello, theirs"];
    a.type("mine, hello");

    await eventually(() => expect(serverContent()).toBe("enc:mine, hello, theirs"));
    // The response brought the other device's text: nothing was refused, nothing fetched again.
    await eventually(() => expect(a.text()).toBe("mine, hello, theirs"));
    expect(world.bodies.map((b) => b.update !== undefined)).toEqual([true]);
    expect(world.gets).toBe(gets);
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("appends over the version it had merged when it took the text, merging a save landed meanwhile", async () => {
    handOverKey();
    world.slowEncryptMs = 1_000;
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("slow, hello");
    await pastSaveDebounce(); // A took its changes and encrypts them for world.slowEncryptMs
    // Meanwhile another device saves the whole text, which the server announces.
    world.clip = savedElsewhere("hello, theirs");
    const stored = new Y.Doc();
    Y.applyUpdateV2(stored, fakeOpen(world.clip.state ?? "", true).subarray(1));
    broadcast({
      event: "saved",
      payload: {
        createdAt: CREATED_AT,
        version: world.clip.version,
        encrypted: true,
        snapshot: fakeSeal(Y.encodeSnapshotV2(Y.snapshot(stored)), true),
      },
    });

    // Refused for what it missed, it loads the clip, merges and appends again, never failing.
    let failed = false;
    await eventually(() => {
      failed ||= a.queryText(/not saved/i) !== null;
      expect(serverContent()).toBe("enc:slow, hello, theirs");
    });
    expect(failed).toBe(false);
    expect(a.text()).toBe("slow, hello, theirs");
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("keeps trying a save refused as stale while the clip can't be fetched", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.staleSaves = 1;
    world.failGet = 503;
    const gets = world.gets;
    a.type("hello, mine");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    // The refusal's fetch fails.
    await eventually(() => expect(world.gets).toBe(gets + 1));
    world.failGet = null;

    await eventually(() => expect(serverContent()).toBe("hello, mine"));
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("backs off and tries again while saves are refused as stale with nothing new to merge", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.staleSaves = 5;
    a.type("hello, mine");
    await pastLongestSaveRetry();
    await eventually(() => expect(serverContent()).toBe("hello, mine"));
    expect(world.saveAttempts).toBe(6);
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("keeps an encrypted clip's first words when its create's answer was lost", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.encrypt("s3cret");
    world.loseNextAnswer = true;
    a.type("my secret");

    await eventually(() => expect(serverContent()).toBe("enc:my secret"));
    await pastLongestSaveRetry();
    await eventually(() => expect(serverContent()).toBe("enc:my secret"));
    expect(a.text()).toBe("my secret");
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("never announces its saves itself: the server does, on a channel only it sends on", async () => {
    const { a } = await openTwoTabs();
    a.type("hello again");
    await eventually(() => expect(serverContent()).toBe("hello again"));
    expect(world.sent.filter((m) => m.event === "saved")).toEqual([]);
    expect(world.announced.filter((m) => m.event === "saved")).toHaveLength(1);
  });

  it.each([408, 429, 503])(
    "keeps retrying a save the server couldn't take yet (%i) until it lands",
    async (status) => {
      const { a, b } = await openTwoTabs();
      world.failSave = status;
      b.type("mine");
      await eventually(() => expect(world.saveAttempts).toBe(2));
      world.failSave = null;

      await expectConverged("mine", a, b);
    },
  );

  it("waits as long as the server asks before saving again", async () => {
    const { a, b } = await openTwoTabs();
    const RETRY_AFTER_MS = 20_000;
    world.failSave = 429;
    world.failSaveRetryAfterMs = RETRY_AFTER_MS;
    b.type("mine");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;

    await advance(RETRY_AFTER_MS - 1);
    expect(world.saveAttempts).toBe(1);
    await advance(1);
    expect(world.saveAttempts).toBe(2);
    await expectConverged("mine", a, b);
  });

  it("saves at once when the user retries, without waiting out the server's wait", async () => {
    const { b } = await openTwoTabs();
    world.failSave = 429;
    world.failSaveRetryAfterMs = 60_000;
    b.type("mine");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;

    await setupUser().click(within(document.body).getByRole("button", { name: /not saved/i }));
    await flushPending();
    expect(world.saveAttempts).toBe(2);
    expect(serverContent()).toBe("mine");
  });

  it("backs off while the server stays too busy to take a save", async () => {
    const { b } = await openTwoTabs();
    vi.spyOn(Math, "random").mockReturnValue(0); // each wait at the low end of its jitter
    const waitBefore = (attempt: number) => backoffDelay(attempt, RETRY_BACKOFF, () => 0);
    world.failSave = 409;
    b.type("mine");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    // Each retry waits twice as long as the one before.
    for (const attempt of [0, 1, 2]) {
      await advance(waitBefore(attempt) - 1);
      expect(world.saveAttempts).toBe(attempt + 1);
      await advance(1);
      expect(world.saveAttempts).toBe(attempt + 2);
    }
    world.failSave = null;
    await advance(waitBefore(3));
    expect(serverContent()).toBe("mine");
  });

  it("saves again after the server was too busy to take a save", async () => {
    const { a, b } = await openTwoTabs();
    world.failSave = 409;
    b.type("mine");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;

    await expectConverged("mine", a, b);
    expect(b.hasRescueBanner()).toBe(false);
  });

  it("warns before closing the tab while edits couldn't be saved", async () => {
    const { b } = await openTwoTabs();
    world.failSave = 413;
    b.type("mine, unsaved");
    await eventually(() => expect(world.saveAttempts).toBe(1));

    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("never announces a save once newer text from another device replaced it", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    a.type("one"); // saved while alone, so not announced
    await eventually(() => expect(serverContent()).toBe("one"));
    const b = openTab();
    await eventually(() => expect(world.members.size).toBe(2));
    await eventually(() => expect(b.text()).toBe("one"));

    b.type("two");
    await expectConverged("two", a, b);
    a.type("two!");
    a.type("two"); // A's next save has nothing to write
    await pastSaveDebounce();

    const announced = world.sent.flatMap((m) => (m.event === "saved" ? [m.payload.version] : []));
    expect(announced).not.toContain(2);
  });
});
