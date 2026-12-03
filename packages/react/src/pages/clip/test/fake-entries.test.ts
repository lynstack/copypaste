import {
  ENTRY_LIMITS,
  entryOf,
  SAVE_CASE,
  SEND_ENTRY_CASES,
  seqThrough,
  TAKE_ENTRIES_CASES,
  type TakeEntriesCase,
  updateOf,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { fakeApi } from "./fake-api";
import { sendEntryByLink, takeEntries } from "./fake-entries";
import { fakeSaves } from "./fake-saves";
import { clipFixture, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

const REF = { slug: "my-clip", createdAt: SAVE_CASE.createdAt };

/** Has the fake server hold an unencrypted clip with an entry of each of `sizes` bytes. */
function holdClip(sizes: readonly number[]) {
  world.clip = clipFixture({ createdAt: SAVE_CASE.createdAt, pendingEntries: sizes.length });
  world.entries = sizes.map((bytes, i) => ({ seq: i + 1, keyId: null, entry: entryOf(bytes) }));
  world.entrySeq = sizes.length;
}

/** The refusal's code a call ends in; null when it was answered. */
const refusalOf = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (err: unknown) => {
      if (err instanceof SharedApi.ApiError) return err.code;
      throw err;
    },
  );

describe("the fake server by the send-entry cases", () => {
  // `sendEntryByLink` sends as a link's holder does, sealed to the clip's key, whatever link is
  // named: of the send's checks it restates the room alone, by an unencrypted clip's entries,
  // which are as long as their text. The fake keeps no clock nor a second request.
  const fakeable = SEND_ENTRY_CASES.filter(
    ({ clip, send }) =>
      clip?.keyed === "plain" &&
      !clip.expired &&
      send.by === "write" &&
      send.key === "clip's" &&
      !send.burnChanged &&
      !send.replayed &&
      !send.otherWrite,
  );

  it("runs each outcome the room decides", () => {
    expect(fakeable.map((c) => c.outcome).sort()).toEqual(["full", "full", "ok", "ok", "ok"]);
  });

  it.each(fakeable)("sends $when: $outcome", ({ clip, send, outcome }) => {
    holdClip(clip?.holds ?? []);
    world.entryRoom = ENTRY_LIMITS;
    const before = world.entries;
    expect(sendEntryByLink(entryOf(send.bytes))).toBe(outcome === "ok");
    const sent = { seq: before.length + 1, keyId: null, entry: entryOf(send.bytes) };
    expect(world.entries).toEqual(outcome === "ok" ? [...before, sent] : before);
    expect(world.clip?.pendingEntries).toBe(world.entries.length);
  });
});

describe("the fake server by the take-entries cases", () => {
  /** Has the clip hold as many entries as a case names; the take it names, and what it leaves. */
  const holding = ({ held, take }: TakeEntriesCase) => {
    holdClip(Array.from({ length: held }, () => 4));
    const { entries } = world;
    const through = seqThrough(
      entries.map((e) => e.seq),
      take.through,
    );
    return { taken: { through, count: take.count }, left: entries.slice(take.through), entries };
  };
  // A count of none reaches no write: the route's schema refuses it first (`TakenEntries`).
  const sendable = TAKE_ENTRIES_CASES.filter((c) => c.take.count > 0);

  it.each(TAKE_ENTRIES_CASES)("takes $when: $taken", (c) => {
    const { taken, left, entries } = holding(c);
    expect(takeEntries(taken)).toBe(c.taken);
    expect(world.entries).toEqual(c.taken ? left : entries);
    expect(world.clip?.pendingEntries).toBe(world.entries.length);
  });

  it.each(sendable)("a drop takes $when: $taken", async (c) => {
    const { taken, left, entries } = holding(c);
    const { api } = fakeApi(SharedApi);
    const version = world.clip?.version;
    const dropping = api.dropEntries(REF, taken);
    if (c.taken) expect(await dropping).toEqual({ pendingEntries: left.length });
    else expect(await refusalOf(dropping)).toBe("entriesChanged");
    expect(world.entries).toEqual(c.taken ? left : entries);
    expect(world.clip?.version).toBe(version);
  });

  it.each(sendable)("an append that merges them takes $when: $taken", async (c) => {
    const { taken, left, entries } = holding(c);
    const { append } = fakeSaves(SharedApi);
    const before = world.clip;
    const appending = append("my-clip", {
      update: updateOf(4),
      baseVersion: before?.version,
      baseCreatedAt: SAVE_CASE.createdAt,
      expectKeyId: null,
      mustExist: true,
      entries: taken,
    });
    if (c.taken) {
      const { clip } = await appending;
      expect(clip.pendingEntries).toBe(left.length);
    } else {
      expect(await refusalOf(appending)).toBe("entriesChanged");
      // Refused, it stored nothing: the clip is as it was.
      expect(world.clip).toEqual(before);
    }
    expect(world.entries).toEqual(c.taken ? left : entries);
  });
});
