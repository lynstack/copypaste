// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it } from "vitest";
import {
  eventually,
  expectConverged,
  openTab,
  openTwoTabs,
  pastSaveDebounce,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { writeLinks } from "../test/fake-links";
import { channelOf, channelsJoined } from "../test/fake-realtime";
import { channelMarkOf, clipFixture, world } from "../test/fake-world";
import { flushPending } from "../test/waits";

setupClipEditorTests();

const READ_LINK = {
  linkId: "77777777-7777-4777-8777-000000000001",
  kind: "read" as const,
  secret: "AbC_-9xyzXYZ0123456789",
  keyId: null,
};

/** The default clip holding a read-only link, on the channels it names. */
function clipWithReadLink() {
  world.links = [READ_LINK];
  world.clip = clipFixture({ channel: channelMarkOf(world.links) });
}

/** Its creator turns the read-only link off on another device. */
function readLinkTurnedOffElsewhere() {
  const before = world.clip;
  if (!before) throw new Error("No clip");
  writeLinks(before, []);
}

// A read link's holder hears the clip's channels: turning the link off or replacing it moves them
// (`clipTopics`), so every device joins the new ones, and the holder's token admits it to none.
describe("ClipEditor on a clip whose read links move its channels", () => {
  it("joins the channels a read link turned off elsewhere moved it to, every page once", async () => {
    clipWithReadLink();
    const { a, b } = await openTwoTabs();
    const again = openTab(); // the same tab as a, as after a language switch
    await eventually(() => expect(again.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(3));
    const left = channelOf(world.clip);
    const joins = world.connects;

    readLinkTurnedOffElsewhere();
    await eventually(() => expect(channelsJoined()).toEqual([channelOf(world.clip)]));
    await flushPending();
    expect(channelOf(world.clip)).not.toBe(left);
    expect([world.connects - joins, world.members.size]).toEqual([3, 3]);

    a.type("hello after");
    await expectConverged("hello after", a, b, again);
  });

  it("joins the moved channels once its own save's response names them, their news lost", async () => {
    clipWithReadLink();
    const { a } = await openTwoTabs();
    const left = channelOf(world.clip);
    world.announcementsLost = true;
    readLinkTurnedOffElsewhere();
    await flushPending();
    expect(channelsJoined()).toEqual([left]);

    a.type("hello, saved");
    await pastSaveDebounce();
    // a, told by its save; the other tab still on the channels it can't know were left.
    await eventually(() =>
      expect(channelsJoined().sort()).toEqual([channelOf(world.clip), left].sort()),
    );
  });
});
