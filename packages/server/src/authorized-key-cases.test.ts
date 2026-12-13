import { copyPathOf } from "@copypaste/core/files";
import type { DbDriver } from "@copypaste/db/driver";
import {
  AUTHORIZED_KEY_CASES,
  KEYED_WRITES,
  type KeyedWrite,
  SAVE_CASE,
  TEST_SITE_LIMITS,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import { clipRow, IN_SLOTS, pendingFileRow, SENT_KEY } from "./test/clip-fixtures.ts";
import { dbDoubles, resetWorld, world } from "./test/clip-route-world.ts";

// The route tests' doubles of the writes made only under the key they were authorized under
// (`lockedUnderKey`) by the cases the SQL tests run on each, so neither can drift.

const db: DbDriver = { call: () => Promise.reject(new Error("The doubles take no driver")) };
const file = pendingFileRow();
const fileDays = TEST_SITE_LIMITS.fileLifetimeDays;

beforeEach(resetWorld);

/** A copy of the pending file begun as the confirmation's first step, under the clip's key. */
async function begunCopy() {
  const copyPath = copyPathOf(file.storage_path, crypto.randomUUID());
  const clip = { ...clipRow(), key_id: world.current?.key_id ?? null };
  expect(await dbDoubles.beginClipFileCopyAsAuthorized(db, clip, { id: file.id, copyPath })).toBe(
    "ok",
  );
  return copyPath;
}

/** Each write, made as authorized against `clip`: its status. */
const WRITES: Record<
  KeyedWrite,
  (clip: { id: string; burn_after_read: boolean; key_id: string | null }) => Promise<string>
> = {
  delete: async (clip) => (await dbDoubles.deleteClipAsAuthorized(db, clip, SENT_KEY)).status,
  removeFile: async (clip) =>
    (await dbDoubles.removeClipFileAsAuthorized(db, clip, file.id)).status,
  removePendingFile: (clip) => dbDoubles.removePendingClipFileAsAuthorized(db, clip, file.id),
  beginFileCopy: (clip) =>
    dbDoubles.beginClipFileCopyAsAuthorized(db, clip, {
      id: file.id,
      copyPath: copyPathOf(file.storage_path, crypto.randomUUID()),
    }),
  confirmFile: async (clip) => {
    const storagePath = await begunCopy();
    const confirming = { id: file.id, storagePath, size: 5, fileDays };
    return (await dbDoubles.confirmClipFileAsAuthorized(db, clip, confirming)).status;
  },
};

const KEYED = { plain: {}, encrypted: IN_SLOTS };
const NAMED = { "clip's": SAVE_CASE.keyId, other: SAVE_CASE.newKeyId, none: null };

describe("the doubles of the writes made only under the key they were authorized under", () => {
  it.each(KEYED_WRITES.flatMap((write) => AUTHORIZED_KEY_CASES.map((c) => ({ write, ...c }))))(
    "$write on $when: $outcome",
    async ({ write, clip, names, outcome }) => {
      world.current = clipRow({ ...KEYED[clip], clip_files: [file] });
      const named = clip === "plain" && names === "clip's" ? null : NAMED[names];
      const authorized = { id: clipRow().id, burn_after_read: false, key_id: named };
      const before = world.current;
      expect(await WRITES[write](authorized)).toBe(outcome);
      if (outcome === "changed") expect(world.current).toEqual(before);
    },
  );
});
