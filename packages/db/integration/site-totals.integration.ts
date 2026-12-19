import type postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { makeClip, session, sql, waitsOnLock, withoutWaiting, type Session } from "./live-db.ts";

/**
 * The locks the site's stored bytes take, as ./row-locks.integration.ts checks them: a session
 * holds the first transaction open, and the test sees the second pass it or wait on it.
 */

/** The stored bytes kept as they go, and as summed from both tables, read on one snapshot. */
const storedBytes = () =>
  sql<{ kept: number; summed: number }[]>`
    select copypaste.file_storage_bytes()::bigint as kept,
      ((select coalesce(sum(size), 0) from copypaste.clip_files where uploaded)
        + (select coalesce(sum(size), 0) from copypaste.storage_gc))::bigint as summed`.then(
    ([row]) => row,
  );

const fold = (run: Session["run"] | postgres.TransactionSql | typeof sql) =>
  run<{ folded: number }[]>`select copypaste.fold_stored_bytes() as folded`.then(
    ([row]) => row?.folded,
  );

/** Where these tests queue objects: due tomorrow, so no other file's cleanup claims them. */
const QUEUED = "it-totals/";

/** Queues an object of `size` bytes at a path of its own, through `run`. */
const queue = (run: Session["run"] | typeof sql, size: number) =>
  run`insert into copypaste.storage_gc (storage_path, delete_after, size)
      values (${QUEUED + crypto.randomUUID()}, now() + interval '1 day', ${size})`;

afterAll(async () => {
  await sql`delete from copypaste.storage_gc where starts_with(storage_path, ${QUEUED})`;
});

describe("the site's stored bytes under their locks", () => {
  it("a fold passes over the rows another holds, and the two lose nothing", async () => {
    await queue(sql, 3);
    await queue(sql, 4);
    const first = await session();
    await fold(first.run);
    // Nothing left that the first doesn't hold: the second folds nothing, without waiting.
    expect(await withoutWaiting((tx) => fold(tx))).toBe(0);
    await first.commit();
    const { kept, summed } = (await storedBytes()) ?? {};
    expect(kept).toBe(summed);
  });

  it("a fold doesn't wait on a write in flight, which it leaves for the next", async () => {
    await queue(sql, 5);
    const writer = await session();
    await queue(writer.run, 6);
    await withoutWaiting((tx) => fold(tx));
    await writer.commit();
    const { kept, summed } = (await storedBytes()) ?? {};
    expect(kept).toBe(summed);
  });

  it("the cleanup doesn't wait on a registration that folded under the site's lock", async () => {
    const clipId = await makeClip();
    await queue(sql, 7);
    await queue(sql, 8);
    const registration = await session();
    const fileId = crypto.randomUUID();
    await registration.run`
      select copypaste.register_clip_file_as_authorized(
        ${clipId}, false, ${fileId}, ${`${clipId}/${fileId}`}, ${`${clipId}/${fileId}.upload`},
        'n', 'text/plain', 5, 10, interval '15 minutes', now() + interval '30 minutes',
        interval '24 hours', null, null, 1000000000000, null)`;
    await withoutWaiting((tx) => tx`select copypaste.reclaim_expired()`);
    await registration.commit();
    const { kept, summed } = (await storedBytes()) ?? {};
    expect(kept).toBe(summed);
  });

  it("a correction waits on another, then adds nothing the first added", async () => {
    await sql`insert into copypaste.stored_bytes (bytes) values (11)`;
    const first = await session();
    const [made] = await first.run<{ added: number }[]>`
      select copypaste.correct_stored_bytes()::int as added`;
    expect(made?.added).toBe(-11);
    const second = await session();
    const waiting = second.run<{ added: number }[]>`
      select copypaste.correct_stored_bytes()::int as added`;
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect((await waiting)[0]?.added).toBe(0);
    await second.commit();
    const { kept, summed } = (await storedBytes()) ?? {};
    expect(kept).toBe(summed);
  });

  it("two clips deleted side by side, each with files, both finish", async () => {
    const clips = [await makeClip(), await makeClip()];
    for (const clipId of clips) {
      await sql`
        insert into copypaste.clip_files (clip_id, storage_path, name, mime, size, uploaded,
            confirm_by, expires_at)
        select ${clipId}, ${clipId} || '/' || n, 'f', 'text/plain', n, true, now(),
          now() + interval '1 day'
        from generate_series(1, 5) n`;
    }
    const first = await session();
    await first.run`select copypaste.delete_clip(${clips[0] ?? ""})`;
    await withoutWaiting((tx) => tx`select copypaste.delete_clip(${clips[1] ?? ""})`);
    await first.commit();
    const { kept, summed } = (await storedBytes()) ?? {};
    expect(kept).toBe(summed);
  });
});
