import { describe, expect, it } from "vitest";
import {
  FILE_DAYS,
  addFile,
  beginCopy,
  createClip,
  db,
  freezeDbClock,
  one,
  registerFile,
  setupMigratedDb,
  updateClipAt,
} from "./test-db.ts";

setupMigratedDb();

/**
 * A clip that expires a minute after the test's transaction began, with a pending upload, the key
 * a confirmation began to copy it to, and a confirmed file.
 */
async function clipEndingSoon(expiresAt: string) {
  const clipId = await createClip(expiresAt);
  const pending = await addFile(clipId, { uploaded: false });
  const { copyPath } = await beginCopy(clipId, pending.id);
  const shown = await addFile(clipId, { uploaded: true });
  return { clipId, pending: pending.id, copyPath, shown: shown.id };
}

type Clip = Awaited<ReturnType<typeof clipEndingSoon>>;

/**
 * Each write to a clip that exists, and what it returns when applied to a live clip, or once the
 * clip expired (`lock_live_clip`). Waiting on another write's lock is `pnpm test:db`'s.
 */
const WRITES: Record<
  string,
  { write: (clip: Clip) => Promise<unknown>; landed: unknown; gone: unknown }
> = {
  "a change (update_clip_at_version)": {
    write: async ({ clipId }) => (await updateClipAt(clipId, 1, { content: "late" }))?.version,
    landed: 2,
    gone: undefined,
  },
  "an append (append_clip_update_as_authorized)": {
    write: async ({ clipId }) =>
      (
        await one<{ r: { status: string } }>(
          "select copypaste.append_clip_update_as_authorized($1, false, null, 1, 'u', 100, 100000) as r",
          [clipId],
        )
      ).r.status,
    landed: "ok",
    gone: "gone",
  },
  "a deletion (delete_clip_as_authorized)": {
    write: async ({ clipId }) =>
      (
        await one<{ r: { status: string } }>(
          "select copypaste.delete_clip_as_authorized($1, false, null, now()) as r",
          [clipId],
        )
      ).r.status,
    landed: "ok",
    gone: "gone",
  },
  "a reveal (burn_on_reveal)": {
    write: async ({ clipId }) => {
      await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
      return one<{ r: { id: string } | null }>(
        "select copypaste.burn_on_reveal($1, null, now()) as r",
        [clipId],
      ).then(
        ({ r }) => (r?.id === clipId ? "burned" : r),
        (err: { code?: string; hint?: string }) => `${err.code} ${err.hint}`,
      );
    },
    landed: "burned",
    // Refused as the clip not found, not as opened by another reader (null).
    gone: "PT409 notFound",
  },
  "a file's registration (register_clip_file_as_authorized)": {
    write: ({ clipId }) => registerFile(clipId, { maxFiles: 10 }),
    landed: "ok",
    gone: "gone",
  },
  "a file's copy begun (begin_clip_file_copy_as_authorized)": {
    write: async ({ clipId, pending }) => (await beginCopy(clipId, pending)).result,
    landed: "ok",
    gone: "gone",
  },
  "a file's confirmation (confirm_clip_file_as_authorized)": {
    write: async ({ clipId, pending, copyPath }) =>
      (
        await one<{ r: { status: string } }>(
          `select copypaste.confirm_clip_file_as_authorized($1, false, null, $2, $3, 10, ${FILE_DAYS})
             as r`,
          [clipId, pending, copyPath],
        )
      ).r.status,
    landed: "ok",
    gone: "gone",
  },
  "a pending file's removal (remove_pending_clip_file_as_authorized)": {
    write: async ({ clipId, pending }) =>
      (
        await one<{ r: string }>(
          "select copypaste.remove_pending_clip_file_as_authorized($1, false, null, $2) as r",
          [clipId, pending],
        )
      ).r,
    landed: "ok",
    gone: "gone",
  },
  "a file's removal (remove_clip_file_as_authorized)": {
    write: async ({ clipId, shown }) =>
      (
        await one<{ r: { status: string } }>(
          "select copypaste.remove_clip_file_as_authorized($1, false, null, $2) as r",
          [clipId, shown],
        )
      ).r.status,
    landed: "ok",
    gone: "gone",
  },
};

/** The clip's row and files as a write would leave them, or null once deleted. */
const stateOf = (clipId: string) =>
  one<{ state: unknown }>(
    `select (select jsonb_build_object('version', version, 'content', content,
       'expires_at', expires_at, 'burn_after_read', burn_after_read)
       from clips where id = $1) as state`,
    [clipId],
  ).then(async ({ state }) => ({
    state,
    files: (
      await db.query<{ id: string; uploaded: boolean }>(
        "select id, uploaded from clip_files where clip_id = $1 order by id",
        [clipId],
      )
    ).rows,
  }));

/** Stops the database's clock `seconds` past the start of the test's transaction. */
async function clockAt(seconds: number) {
  const { started } = await one<{ started: Date }>("select now() as started");
  freezeDbClock(new Date(started.getTime() + seconds * 1000));
}

describe.each(Object.entries(WRITES))("%s", (_, { write, landed, gone }) => {
  it("lands on a clip still live when it takes the lock", async () => {
    const clip = await clipEndingSoon("now() + interval '1 minute'");
    await clockAt(59);
    expect(await write(clip)).toEqual(landed);
  });

  it("is refused as gone once the clip expired, though it was live when the request began", async () => {
    const clip = await clipEndingSoon("now() + interval '1 minute'");
    await clockAt(0);
    const before = await stateOf(clip.clipId);
    await clockAt(61);
    expect(await write(clip)).toEqual(gone);
    const after = await stateOf(clip.clipId);
    // A reveal's setup turned burn-after-read on; nothing the write itself would change moved.
    expect({ ...after, state: { ...(after.state as object), burn_after_read: false } }).toEqual(
      before,
    );
  });
});

it("doesn't bring back a clip kept while in use once it expired", async () => {
  const clipId = await createClip(null, 1);
  await db.query("update clips set expires_at = now() + interval '1 minute' where id = $1", [
    clipId,
  ]);
  await clockAt(61);
  expect(await updateClipAt(clipId, 1, { content: "late" })).toBeNull();
  const { live } = await one<{ live: boolean }>(
    "select expires_at > now() + interval '1 minute' as live from clips where id = $1",
    [clipId],
  );
  expect(live).toBe(false);
});
