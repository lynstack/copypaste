// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it, vi } from "vitest";
import type * as SharedConfig from "#/shared/config";
import { encodeState, seedDoc } from "#/shared/crdt";
import { eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { fakeSeal } from "../test/fake-crypto";
import { serverText } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdMarked } from "../test/held-requests";
import { hidePage } from "../test/page-visibility";
import { flushPending } from "../test/waits";

// A state past a few hundred bytes is saved without it: the text regrows from its own seed.
vi.mock("#/shared/config", async (importOriginal) => ({
  ...(await importOriginal<typeof SharedConfig>()),
  MAX_CRDT_STATE_BYTES: 420,
  MAX_STORED_CRDT_STATE_BYTES: 2_000,
}));

setupClipEditorTests();

describe("ClipEditor saving beside a save in flight, past what its state may hold", () => {
  it("never names a save in flight that regrew the text from its own seed", async () => {
    world.clip = clipFixture({ state: fakeSeal(encodeState(seedDoc("hello", "hello")), false) });
    world.announcementsLost = true;
    world.logCap = 1;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const text = `hello ${"x".repeat(600)}`;
    a.type(text);
    await eventually(() => expect(serverText()).toBe(text));
    const answer = holdMarked("slow", "long");
    // Refused as the log is full, it goes as the whole text, too large for its state.
    a.type(`${text} long`);
    await eventually(() => expect(world.clip?.state).toBeNull());
    const sent = world.bodies.length;
    a.type(`${text} long more`);
    hidePage();
    try {
      await eventually(() => expect(world.bodies.length).toBe(sent + 1));
      expect(world.bodies.at(-1)).toHaveProperty("update");
      expect(world.bodies.at(-1)).not.toHaveProperty("besideSaveId");
    } finally {
      await answer();
    }
  });

  it("sends nothing beside it that would have to go without its state", async () => {
    world.clip = clipFixture({ state: fakeSeal(encodeState(seedDoc("hello", "hello")), false) });
    // No announcement reaches the tab: the save beside the first is all a frozen page sends.
    world.announcementsLost = true;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const answer = holdMarked("slow", "long");
    const first = `hello, long ${"x".repeat(250)}`;
    a.type(first);
    await eventually(() => expect(world.bodies).toHaveLength(1));
    // A deletion, past what the state may hold: only the whole text, without its state, goes.
    a.type(`hello, long ${"x".repeat(500)}`);
    a.type(`hello, long ${"x".repeat(490)}`);
    hidePage();
    try {
      await flushPending();
      expect(world.bodies).toHaveLength(1);
      expect(serverText()).toBe(first);
    } finally {
      await answer();
    }
  });
});
