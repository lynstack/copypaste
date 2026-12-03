// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it } from "vitest";
import { broadcast, eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { serverText } from "../test/fake-server-text";
import { ATTACHED_FILE, clipFixture, world } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { flushPending } from "../test/waits";

setupClipEditorTests();

/** Opens the clip and waits until it is on its channel, which loads it again on every join. */
async function openLive() {
  const a = openTab();
  await eventually(() => expect(a.text()).toBe("hello"));
  await eventually(() => expect(world.members.size).toBe(1));
  return a;
}

/** Asks every open tab to catch up, as a join or a change message does, and waits for the loads. */
async function catchUp() {
  const gets = world.gets;
  broadcast({ event: "changed", payload: {} });
  await eventually(() => expect(world.gets).toBeGreaterThan(gets));
  await flushPending();
}

describe("ClipEditor loading only what changed", () => {
  it("is told nothing changed while the clip is as the tab holds it", async () => {
    const a = await openLive();
    const unchanged = world.unchangedGets;
    await catchUp();

    expect(world.unchangedGets).toBe(unchanged + 1);
    expect(a.text()).toBe("hello");
  });

  it("loads the clip whole once another device changed it", async () => {
    const a = await openLive();
    const clip = world.clip ?? clipFixture();
    // Attached elsewhere.
    world.clip = { ...clip, files: [ATTACHED_FILE], version: clip.version + 1 };
    const unchanged = world.unchangedGets;
    await catchUp();

    await a.findText(/notes\.txt/);
    expect(world.unchangedGets).toBe(unchanged);
  });

  it("holds the version its own save moved the clip to", async () => {
    const a = await openLive();
    a.type("hello, mine");
    await eventually(() => expect(serverText()).toBe("hello, mine"));
    const unchanged = world.unchangedGets;
    await catchUp();

    expect(world.unchangedGets).toBe(unchanged + 1);
  });

  it("holds the version attaching a file moved the clip to, so the next save isn't refused", async () => {
    world.storageAnswers = true;
    const a = await openLive();
    a.paste(new File(["x"], "pasted.txt", { type: "text/plain" }));
    await eventually(() => expect(world.clip?.files).toHaveLength(1));
    await a.findText(/upload-1/);
    const unchanged = world.unchangedGets;
    await catchUp();
    expect(world.unchangedGets).toBe(unchanged + 1);

    const gets = world.gets;
    a.type("hel"); // a deletion: saved whole, over the version this tab holds
    await eventually(() => expect(serverText()).toBe("hel"));
    expect(world.gets).toBe(gets);
  });

  it("keeps a file it attached when a load read before the attaching lands after it", async () => {
    world.storageAnswers = true;
    const a = await openLive();
    const answerSave = holdMarked("slow", "slow");
    a.type("hello slow"); // saved at once, its response late: the session's queue waits on it
    await eventually(() => expect(serverText()).toBe("hello slow"));
    const answerLoad = holdAt("getGate");
    await catchUp(); // a load reads the clip with no file
    world.getGate = null;
    await answerLoad(); // its response waits in the queue behind the save's

    a.paste(new File(["x"], "pasted.txt", { type: "text/plain" }));
    await eventually(() => expect(world.clip?.files).toHaveLength(1));
    await answerSave();
    await flushPending();
    await a.findText(/upload-1/);
  });

  it("holds the version removing a file moved the clip to", async () => {
    world.clip = { ...clipFixture(), files: [ATTACHED_FILE] };
    const a = await openLive();
    await a.findText(/notes\.txt/);
    await a.removeFile();
    await eventually(() => expect(world.clip?.files).toEqual([]));
    await eventually(() => expect(a.queryText(/notes\.txt/)).toBeNull());
    const unchanged = world.unchangedGets;
    await catchUp();

    expect(world.unchangedGets).toBe(unchanged + 1);
    expect(a.queryText(/notes\.txt/)).toBeNull();
  });
});
