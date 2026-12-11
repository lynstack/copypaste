// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { api, ApiError } from "#/shared/api";
import type * as SharedConfig from "#/shared/config";
import { encodeChangesSince, replaceText, seedClientId, seedDoc } from "#/shared/crdt";
import {
  broadcast,
  eventually,
  expectConverged,
  openTab,
  openTwoTabs,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { fakeOpen, fakeSeal } from "../test/fake-crypto";
import {
  appendedElsewhere,
  appendedUpdateElsewhere,
  serverText,
  clipWithState,
} from "../test/fake-server-text";
import { world } from "../test/fake-world";
import { flushPending } from "../test/waits";

// Folded after a few updates, and too large to append past a few hundred bytes: the stored cap
// of a 420-byte state, as `clip-limits.ts` derives it.
vi.mock("#/shared/config", async (importOriginal) => ({
  ...(await importOriginal<typeof SharedConfig>()),
  FOLD_AFTER_UPDATES: 3,
  MAX_CRDT_STATE_BYTES: 420,
  MAX_STORED_CRDT_STATE_BYTES: 600,
}));

setupClipEditorTests();

describe("ClipEditor appends", () => {
  it("sends only what it typed, not the whole text and state", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("hello!");
    await eventually(() => expect(serverText()).toBe("hello!"));
    const [body] = world.bodies;
    expect(body).toMatchObject({ mustExist: true, baseVersion: 1, expectKeyId: null });
    expect(body).not.toHaveProperty("content");
    expect(body).not.toHaveProperty("state");
    // Within its cap, the snapshot goes with it, for the other devices to merge without a load.
    expect(body).toHaveProperty("snapshot");
  });

  it("loads a text with the updates saved beyond its state merged in", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hello, one");
    appendedElsewhere("hello, one, two");
    expect(world.clip?.content).toBe("hello");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello, one, two"));
    a.type("hello, one, two, three");
    await eventually(() => expect(serverText()).toBe("hello, one, two, three"));
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("folds the updates into the state once they pile up", async () => {
    world.clip = clipWithState();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    for (const text of ["hello 1", "hello 12", "hello 123"]) {
      a.type(text);
      await eventually(() => expect(serverText()).toBe(text));
    }
    await eventually(() => expect(world.clip?.content).toBe("hello 123"));
    expect(world.clip?.updates).toEqual([]);
    expect(world.bodies.at(-1)).toMatchObject({ content: "hello 123" });
  });

  it("tries no second fold on a day the server refused one for its address's budget", async () => {
    world.clip = clipWithState();
    world.addressRewroteItsDay = true;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const typeInTurn = async (...texts: string[]) => {
      for (const text of texts) {
        a.type(text);
        await eventually(() => expect(serverText()).toBe(text));
      }
      await pastSaveDebounce();
    };
    const wholeSaves = () => world.bodies.filter((b) => b.content !== undefined).length;

    await typeInTurn("hello 1", "hello 12", "hello 123", "hello 1234", "hello 12345");
    expect(wholeSaves()).toBe(1);

    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    world.addressRewroteItsDay = false;
    await typeInTurn("hello 123456");
    expect(wholeSaves()).toBe(2);
    expect(world.clip?.updates).toEqual([]);
  });

  it("folds at the next append once a fold failed for a reason that may pass", async () => {
    world.clip = clipWithState();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    vi.spyOn(api, "saveText").mockRejectedValueOnce(new ApiError(503, "refused"));
    for (const text of ["hello 1", "hello 12", "hello 123"]) {
      a.type(text);
      await eventually(() => expect(serverText()).toBe(text));
    }
    await pastSaveDebounce();
    expect(world.clip?.updates).toHaveLength(3);
    a.type("hello 1234");
    await eventually(() => expect(world.clip?.content).toBe("hello 1234"));
    expect(world.clip?.updates).toEqual([]);
  });

  it("saves the whole text and state when the server holds as many updates as it may", async () => {
    world.logCap = 1;
    world.clip = clipWithState();
    appendedElsewhere("hello, theirs");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello, theirs"));
    a.type("mine, hello, theirs");

    await eventually(() => expect(world.clip?.content).toBe("mine, hello, theirs"));
    expect(world.clip?.updates).toEqual([]);
    expect(world.bodies.map((b) => (b.update ? "append" : "whole"))).toEqual(["append", "whole"]);
  });

  it("saves the whole text when what it typed is too large to append", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const long = `hello ${"x".repeat(600)}`;
    a.type(long);
    await eventually(() => expect(world.clip?.content).toBe(long));
    expect(world.bodies.map((b) => (b.update ? "append" : "whole"))).toEqual(["whole"]);
  });

  it("saves the whole text and state when it deletes words, so none stays on the server", async () => {
    world.clip = clipWithState("hello");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("hello, my password");
    await eventually(() => expect(serverText()).toBe("hello, my password"));
    expect(world.clip?.updates).toHaveLength(1);
    a.type("hello");

    await eventually(() => expect(world.clip?.updates).toEqual([]));
    expect(world.clip?.content).toBe("hello");
    expect(world.bodies.map((b) => (b.update ? "append" : "whole"))).toEqual(["append", "whole"]);
    expect(JSON.stringify(world.clip)).not.toContain(btoa("password").slice(0, 8));
    expect(new TextDecoder().decode(fakeOpen(world.clip?.state ?? "", false))).not.toContain(
      "password",
    );
  });

  it("owes a whole save when it deletes words a stored update holds, sending it though refused", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    // Another device types a word, appends it and sends it live; this device deletes it before
    // anything it heard from the server counts it.
    const theirs = seedDoc("hello", "hello");
    const before = Y.encodeStateVector(theirs);
    replaceText(theirs, "hello SECRET", "elsewhere");
    const stored = encodeChangesSince(theirs, before);
    appendedUpdateElsewhere(stored);
    broadcast({
      event: "update",
      payload: {
        update: fakeSeal(stored.subarray(1), false),
        root: seedClientId("hello"),
        encrypted: false,
      },
    });
    await eventually(() => expect(a.text()).toBe("hello SECRET"));
    // Another device's whole saves commit before each of its next two: both refused, it sends a
    // new whole save after each.
    world.savedFirst = ["hello", "hello, theirs"];
    a.type("hello");

    await eventually(() => expect(serverText()).toBe("hello, theirs"));
    // The append, then only whole saves: two refused, and the last committed.
    const [first, ...rest] = world.bodies.map((b) => (b.update ? "append" : "whole"));
    expect(first).toBe("append");
    expect(rest).toEqual(["whole", "whole", "whole"]);
    expect(world.clip?.updates).toEqual([]);
    expect(new TextDecoder().decode(fakeOpen(world.clip?.state ?? "", false))).not.toContain(
      "SECRET",
    );
    expect(a.text()).toBe("hello, theirs");
  });

  it("merges another device's append from the server's announcement, without loading", async () => {
    const { a, b } = await openTwoTabs();
    const gets = world.gets;
    b.type("hello, from B");
    await expectConverged("hello, from B", a, b);
    expect(world.gets).toBe(gets);
    // Both tabs are at the version the append moved the clip to, so a load would get 304
    // (unchanged).
    a.type("hello, from B and A");
    await expectConverged("hello, from B and A", a, b);
    expect(world.gets).toBe(gets);
  });
});
