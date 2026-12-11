import type { DbDriver } from "@copypaste/db/driver";
import type { ClipLinkRow } from "@copypaste/db/rows";
import {
  ENTRY_LIMITS,
  entryOf,
  SAVE_CASE,
  SEND_ENTRY_CASES,
  seqThrough,
  TAKE_ENTRIES_CASES,
  type TakeEntriesCase,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import { clipRow, IN_SLOTS } from "./test/clip-fixtures.ts";
import { dbDoubles, resetWorld, world } from "./test/clip-route-world.ts";
import { entryDoubles } from "./test/entry-doubles.ts";

// The route tests' doubles of the entry writes (`test/entry-doubles.ts`, and the append's in
// `test/clip-route-world.ts`) by the cases the SQL tests run on `send_clip_entry_as_authorized`
// and `take_clip_entries`, so neither can drift.

const db: DbDriver = { call: () => Promise.reject(new Error("The doubles take no driver")) };
const KEY = "88888888-8888-4888-8888-888888888888";
const LINKS = {
  write: "66666666-6666-4666-8666-000000000001",
  read: "66666666-6666-4666-8666-000000000002",
  off: "66666666-6666-4666-8666-000000000003",
  "other clip's": "66666666-6666-4666-8666-000000000004",
} as const;

beforeEach(resetWorld);

/** Has the clip hold an entry of each of `sizes` bytes, as sent in that order. */
function holdEntries(sizes: readonly number[]) {
  const key_id = world.current?.key_id ?? null;
  world.entries = sizes.map((bytes, i) => ({ seq: i + 1, key_id, entry: entryOf(bytes) }));
  world.entrySeq = sizes.length;
  world.current = world.current && { ...world.current, pending_entries: sizes.length };
}

describe("the entry writes' doubles by the send-entry cases", () => {
  it.each(SEND_ENTRY_CASES)("answers $when: $outcome", async ({ clip, send, outcome }) => {
    const keyId = clip?.keyed === "encrypted" ? SAVE_CASE.keyId : null;
    const linkRow = (kind: "read" | "write"): ClipLinkRow => ({
      link_id: LINKS[kind],
      kind,
      secret: "AbC_-9xyzXYZ0123456789",
      key_id: keyId,
    });
    world.current =
      clip &&
      clipRow({
        ...(keyId === null ? {} : IN_SLOTS),
        expires_at: clip.expired ? "2000-01-01T00:00:00.000Z" : "2099-01-01T00:00:00.000Z",
        clip_links: [linkRow("read"), linkRow("write")],
      });
    holdEntries(clip?.holds ?? []);
    const sending = (sealedTo = send.key) =>
      entryDoubles.sendClipEntryAsAuthorized(
        db,
        { id: clipRow().id, burn_after_read: send.burnChanged ?? false, key_id: keyId },
        {
          linkId: LINKS[send.by],
          keyId: { "clip's": keyId, other: SAVE_CASE.newKeyId, none: null }[sealedTo],
          entry: entryOf(send.bytes),
          maxEntries: ENTRY_LIMITS.entries,
          maxBytes: ENTRY_LIMITS.bytes,
        },
        KEY,
        null,
      );
    // The first copy of a request sent again, which committed: sealed to the clip's key.
    if (send.replayed) await sending("clip's");
    if (send.otherWrite) {
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "add_link",
        version: 1,
        answer: { link_id: "l1" },
      });
    }
    const before = { entries: world.entries, clip: world.current };
    const answer = await sending();
    if (outcome === "ok") expect(answer.status).toBe("ok");
    else expect(answer).toEqual({ status: outcome });
    if (answer.status !== "ok") {
      expect({ entries: world.entries, clip: world.current }).toEqual(before);
      return;
    }
    const kept = [
      ...before.entries,
      { seq: answer.seq, key_id: keyId, entry: entryOf(send.bytes) },
    ];
    expect(world.entries).toEqual(kept);
    // It moves no version: the clip only counts one more.
    expect(world.current).toEqual({ ...before.clip, pending_entries: kept.length });
  });
});

describe("the entry writes' doubles by the take-entries cases", () => {
  /** Has the clip hold as many entries as a case names; the take it names, and what it leaves. */
  const holding = ({ held, take }: TakeEntriesCase) => {
    world.current = clipRow();
    holdEntries(Array.from({ length: held }, () => 4));
    const { entries } = world;
    const through = seqThrough(
      entries.map((e) => e.seq),
      take.through,
    );
    return { taken: { through, count: take.count }, left: entries.slice(take.through), entries };
  };
  const authorized = { id: clipRow().id, burn_after_read: false, key_id: null };

  it.each(TAKE_ENTRIES_CASES)("a drop takes $when: $taken", async (c) => {
    const { taken, left, entries } = holding(c);
    const version = world.current?.version;
    const answer = await entryDoubles.dropClipEntriesAsAuthorized(db, authorized, taken);
    if (c.taken) expect(answer).toMatchObject({ status: "ok", pending_entries: left.length });
    else expect(answer).toEqual({ status: "entriesChanged" });
    expect(world.entries).toEqual(c.taken ? left : entries);
    expect(world.current).toMatchObject({
      version,
      pending_entries: (c.taken ? left : entries).length,
    });
  });

  it.each(TAKE_ENTRIES_CASES)("an append that merges them takes $when: $taken", async (c) => {
    const { taken, left, entries } = holding(c);
    const before = world.current;
    const answer = await dbDoubles.appendClipUpdateAsAuthorized(
      db,
      authorized,
      { update: "dQ==", entries: taken },
      null,
    );
    if (c.taken)
      expect(answer).toMatchObject({ status: "ok", clip: { pending_entries: left.length } });
    else expect(answer).toEqual({ status: "entriesChanged" });
    expect(world.entries).toEqual(c.taken ? left : entries);
    // Refused, it stored nothing: the clip is as it was.
    if (!c.taken) expect(world.current).toEqual(before);
  });
});
