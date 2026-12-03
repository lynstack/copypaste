// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it } from "vitest";
import { encodeState, seedDoc } from "#/shared/crdt";
import { MESSAGES } from "#/shared/i18n";
import {
  eventually,
  expectConverged,
  openTab,
  openTwoTabs,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { fakeOpen, fakeSeal, handOverKey } from "../test/fake-crypto";
import {
  appendedElsewhere,
  clipWithState,
  serverContent,
  serverText,
} from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdMarked } from "../test/held-requests";
import { hidePage } from "../test/page-visibility";

setupClipEditorTests();

/** An encrypted clip under the handed-over key, its text "hello" with a state sealed beside it. */
function encryptedWithState() {
  handOverKey();
  const state = fakeSeal(encodeState(seedDoc("hello", "enc:hello")), true);
  return clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello", state });
}

const kinds = () => world.bodies.map((b) => (b.update ? "append" : "whole"));

describe("ClipEditor catching up from a refused save", () => {
  it("sends again what another device's deletion left behind, without loading the clip", async () => {
    world.clip = clipWithState();
    const { a, b } = await openTwoTabs();
    b.type("hello there");
    await expectConverged("hello there", a, b);
    // The server's announcement of the deletion never reaches the other tab.
    world.announcementsLost = true;
    b.type("hello");
    await expectConverged("hello", a, b);
    const gets = world.gets;
    const sentBefore = world.bodies.length;

    a.type("hello, mine");
    await expectConverged("hello, mine", a, b);
    expect(world.gets).toBe(gets);
    expect(world.caughtUp).toBe(1);
    // It deletes text it can't know the server dropped: a whole save, refused, then what is left.
    expect(kinds().slice(sentBefore)).toEqual(["whole", "append"]);
    // Nothing deleted stayed readable beside the state.
    expect(
      world.clip?.updates.map((u) => new TextDecoder().decode(fakeOpen(u, false))),
    ).not.toEqual(expect.arrayContaining([expect.stringContaining("there")]));
  });

  it("catches up on an encrypted clip, opening the updates it lacks, without loading it", async () => {
    world.clip = encryptedWithState();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const gets = world.gets;
    // Appended on the server alone: this tab hears of it only from its save's refusal.
    appendedElsewhere("hello, theirs");

    a.type("hell");
    await eventually(() => expect(serverContent()).toBe("enc:hell, theirs"));
    expect(a.text()).toBe("hell, theirs");
    expect(world.caughtUp).toBe(1);
    expect(world.gets).toBe(gets);
  });

  it("merges what another device appended to an encrypted clip from its own append's answer", async () => {
    world.clip = encryptedWithState();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const gets = world.gets;
    appendedElsewhere("hello, theirs");

    a.type("mine, hello");
    await eventually(() => expect(a.text()).toBe("mine, hello, theirs"));
    expect(world.bodies.map((b) => (b.update ? "append" : "whole"))).toEqual(["append"]);
    expect(serverText()).toBe("mine, hello, theirs");
    expect(world.gets).toBe(gets);
  });

  it("saves its deletion again over a setting changed elsewhere, without loading the clip", async () => {
    world.clip = clipWithState("hello world");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello world"));
    // Another device changed a setting: the version moved, the text didn't.
    world.clip = { ...world.clip, version: world.clip.version + 1 };
    const gets = world.gets;

    a.type("hello");
    await eventually(() => expect(serverText()).toBe("hello"));
    expect(world.gets).toBe(gets);
    expect(world.caughtUp).toBe(1);
    expect(kinds()).toEqual(["whole", "whole"]);
  });

  it("loads the clip when what it lacks is a state it never got", async () => {
    world.clip = clipWithState();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // Another device's whole save, of a state this tab never got.
    world.clip = { ...clipWithState("hello, theirs"), version: 2 };
    const gets = world.gets;

    a.type("hello!");
    await a.findText(MESSAGES.en.clip.unsaved.samePart);
    expect(world.gets).toBe(gets + 1);
    expect(world.caughtUp).toBe(1);
    expect(a.text()).toBe("hello, theirs");
    expect(serverText()).toBe("hello, theirs");
    expect(await a.copyRescued()).toBe("!");
  });
});

describe("ClipEditor saving beside a save in flight as the page hides", () => {
  it("lands the newest words though the save in flight landed first", async () => {
    world.clip = clipWithState("hello world");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello world"));
    // No announcement reaches the tab: only the save beside the first can commit its text.
    world.announcementsLost = true;
    const answerFirst = holdMarked("slow", "hello");
    a.type("hello");
    await eventually(() => expect(serverText()).toBe("hello"));
    a.type("hello again");

    hidePage();
    try {
      // The page may be frozen from here: the save sent beside the first must commit on its own.
      await eventually(() => expect(serverText()).toBe("hello again"));
      expect(world.bodies.at(-1)).toMatchObject({ besideSaveId: world.bodies[0]?.saveId });
    } finally {
      await answerFirst();
    }
    await eventually(() => expect(world.savesInFlight).toBe(0));
    expect(serverText()).toBe("hello again");
  });

  it("folds a deletion made while the first save was on its way", async () => {
    world.clip = clipWithState("hello");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // No announcement reaches the tab: only the save beside the first can commit its text.
    world.announcementsLost = true;
    const answerFirst = holdMarked("slow", "secret");
    a.type("hello secret");
    await eventually(() => expect(serverText()).toBe("hello secret"));
    a.type("hello");

    hidePage();
    try {
      await eventually(() => expect(serverText()).toBe("hello"));
      expect(kinds()).toEqual(["append", "whole"]);
      expect(world.clip?.updates).toEqual([]);
    } finally {
      await answerFirst();
    }
  });
});
