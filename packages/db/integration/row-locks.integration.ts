import { describe, expect, it } from "vitest";
import { makeClip, session, sql, waitsOnLock, withoutWaiting, type Session } from "./live-db.ts";
import { ENTRY_KEY, keySlot, PROOF_HASH } from "../tests/test-db.ts";

/**
 * Each write a concurrent one could slip past is made under the clip's row lock: the second
 * waits for the first to commit, then decides on what it committed. A session holds the first
 * transaction open; the test sees the second wait on its lock, commits the first, and checks
 * what the second decided.
 */

/** A file whose expiry passed, which the cleanup's sweep deletes, and its key. */
async function expiredFile(clipId: string) {
  const path = `${clipId}/${crypto.randomUUID()}`;
  await sql`
    insert into copypaste.clip_files
      (clip_id, storage_path, name, mime, size, uploaded, confirm_by, expires_at)
    values (${clipId}, ${path}, 'f', 'text/plain', 5, true, now() - interval '1 day',
            now() - interval '1 minute')`;
  return path;
}

describe("under the clip's row lock", () => {
  it("one reader alone burns a burn-after-read clip", async () => {
    const clipId = await makeClip({ burnAfterRead: true });
    const first = await session();
    const second = await session();
    const burn = (run: Session["run"]) =>
      run<{ burned: unknown }[]>`
        select copypaste.burn_on_reveal(${clipId}, null, now(), null) as burned`.then(
        ([row]) => row?.burned,
      );
    expect(await burn(first.run)).toMatchObject({ id: clipId });
    const waiting = burn(second.run);
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBeNull();
    await second.commit();
  });

  it("a burn waiting on its creator's change of key is refused, deleting nothing", async () => {
    const clipId = await makeClip({ burnAfterRead: true });
    const creator = await session();
    const reader = await session();
    const text = { content: "x", crdt_state: null, crdt_snapshot: null, last_save_id: null };
    await creator.run`
      select copypaste.rekey_clip_as_authorized(
        ${clipId}, true, 1, null, '{}', ${sql.json(text)}, 's', ${PROOF_HASH},
        ${sql.json([keySlot("passphrase")])}, '{}'::jsonb, '[]'::jsonb, null,
        ${sql.json(ENTRY_KEY)}
      )`;
    // Checked the unencrypted clip it was shown: no key.
    const waiting = reader.run`select copypaste.burn_on_reveal(${clipId}, null, now(), null)`;
    await waitsOnLock(reader.pid, waiting);
    await creator.commit();
    await expect(waiting).rejects.toMatchObject({ code: "PT409", hint: "encryption" });
    await reader.rollback();
    const [kept] = await sql<{ key_id: string }[]>`
      select key_id from copypaste.clips where id = ${clipId}`;
    expect(kept).toEqual({ key_id: "s" });
  });

  it("a clip extended while its expired deletion waits is kept", async () => {
    const clipId = await makeClip({ expiresAt: "now() - interval '1 minute'" });
    const first = await session();
    const second = await session();
    // Written straight to the row: the API's own writes refuse an expired clip (clip_is_live),
    // so what extends it here stands for any write that holds the lock as it commits.
    await first.run`
      update copypaste.clips set expires_at = '2099-01-01T00:00:00Z' where id = ${clipId}`;
    const waiting = second.run<{ deleted: boolean }[]>`
      select copypaste.delete_expired_clip(${clipId}) as deleted`.then(([row]) => row?.deleted);
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe(false);
    await second.commit();
    const [kept] = await sql`select 1 from copypaste.clips where id = ${clipId}`;
    expect(kept).toBeDefined();
  });

  it("an append waiting on a whole save is refused as behind the text it replaced", async () => {
    const clipId = await makeClip();
    const first = await session();
    const second = await session();
    await first.run`
      select copypaste.update_clip_at_version(
        ${clipId}, 1, ${sql.json({ content: "whole", snapshot_version: 2 })}, null)`;
    const waiting = second.run<{ r: { status: string } }[]>`
      select copypaste.append_clip_update_as_authorized(${clipId}, false, null, 1, 'AAAA', 500, 1000000) as r`.then(
      ([row]) => row?.r.status,
    );
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe("behind");
    await second.commit();
  });

  it("the cleanup passes over an expired clip another transaction holds, waiting for none", async () => {
    const clipId = await makeClip({ expiresAt: "now() - interval '1 minute'" });
    const holder = await session();
    await holder.run`select 1 from copypaste.clips where id = ${clipId} for update`;
    await withoutWaiting((tx) => tx`select copypaste.reclaim_expired()`);
    const [held] = await sql`select 1 from copypaste.clips where id = ${clipId}`;
    expect(held).toBeDefined();
    await holder.rollback();
    await sql`select copypaste.reclaim_expired()`;
    const [gone] = await sql`select 1 from copypaste.clips where id = ${clipId}`;
    expect(gone).toBeUndefined();
  });

  it("a clip's deletion takes its file rows before their queued objects, as the cleanup does", async () => {
    // Taken the other way round, a deletion and the cleanup's sweep of an expired file deadlock:
    // each holds one row the other waits for.
    const clipId = await makeClip();
    const path = await expiredFile(clipId);
    await sql`insert into copypaste.storage_gc values (${path}, now() - interval '1 minute')`;
    const sweep = await session();
    await sweep.run`select 1 from copypaste.clip_files where storage_path = ${path} for update`;
    const deletion = await session();
    const waiting = deletion.run`select copypaste.delete_clip(${clipId}, now())`;
    await waitsOnLock(deletion.pid, waiting);
    const queued = await sql
      .begin(async (tx) => {
        await tx`select 1 from copypaste.storage_gc where storage_path = ${path} for update nowait`;
        return "free";
      })
      .catch((err: { code?: string }) => err.code);
    expect(queued).toBe("free");
    await sweep.commit();
    await waiting;
    await deletion.commit();
    await sql`delete from copypaste.storage_gc where storage_path = ${path}`;
  });

  it("forgetting deleted objects passes over one a deletion holds, waiting for none", async () => {
    // Waiting, it could deadlock with a deletion queueing the same objects in another order.
    const path = `it-${crypto.randomUUID()}`;
    await sql`insert into copypaste.storage_gc values (${path}, now() - interval '1 minute')`;
    const holder = await session();
    await holder.run`select 1 from copypaste.storage_gc where storage_path = ${path} for update`;
    const forgotten = await withoutWaiting(async (tx) => {
      const [row] = await tx<{ n: number }[]>`
        select copypaste.forget_storage_objects(array[${path}]) as n`;
      return row?.n;
    });
    expect(forgotten).toBe(0);
    await holder.rollback();
    const [row] = await sql<{ n: number }[]>`
      select copypaste.forget_storage_objects(array[${path}]) as n`;
    expect(row?.n).toBe(1);
  });

  it("putting off objects passes over one a deletion holds, waiting for none", async () => {
    // As forgetting: waiting, it could deadlock with a deletion queueing the same objects.
    const path = `it-${crypto.randomUUID()}`;
    await sql`insert into copypaste.storage_gc values (${path}, now() - interval '1 minute')`;
    const holder = await session();
    await holder.run`select 1 from copypaste.storage_gc where storage_path = ${path} for update`;
    const postponed = await withoutWaiting(async (tx) => {
      const [row] = await tx<{ n: number }[]>`
        select copypaste.postpone_storage_objects(array[${path}], 3600) as n`;
      return row?.n;
    });
    expect(postponed).toBe(0);
    await holder.rollback();
    const [row] = await sql<{ n: number }[]>`
      select copypaste.postpone_storage_objects(array[${path}], 3600) as n`;
    expect(row?.n).toBe(1);
    await sql`delete from copypaste.storage_gc where storage_path = ${path}`;
  });

  it("an open renews a clip kept while in use, passing over one a write holds", async () => {
    // Waiting would hold every load of the clip behind a write, which renews it anyway.
    const clipId = await makeClip({ expiresAt: "null", keptDays: 3 });
    await sql`update copypaste.clips set expires_at = now() + interval '1 day' where id = ${clipId}`;
    const [{ slug } = { slug: "" }] = await sql<{ slug: string }[]>`
      select slug from copypaste.clips where id = ${clipId}`;
    const left = async () => {
      const [row] = await sql<{ days: number }[]>`
        select round(extract(epoch from expires_at - now()) / 86400)::int as days
        from copypaste.clips where id = ${clipId}`;
      return row?.days;
    };
    const writer = await session();
    await writer.run`select 1 from copypaste.clips where id = ${clipId} for update`;
    await withoutWaiting((tx) => tx`select copypaste.find_and_renew_clip(${slug}, '{}')`);
    expect(await left()).toBe(1);
    await writer.rollback();
    await sql`select copypaste.find_and_renew_clip(${slug}, '{}')`;
    expect(await left()).toBe(3);
  });

  it("a burn waiting on the sweep of an expired file leaves that object the sweep's time", async () => {
    // The sweep deleted the row first: its object goes now, not at the burn's later time.
    const clipId = await makeClip({ burnAfterRead: true });
    const path = await expiredFile(clipId);
    const sweep = await session();
    await sweep.run`delete from copypaste.clip_files where storage_path = ${path}`;
    const burn = await session();
    const waiting = burn.run`select copypaste.burn_on_reveal(${clipId}, null, now() + interval '1 hour', null)`;
    await waitsOnLock(burn.pid, waiting);
    await sweep.commit();
    await waiting;
    await burn.commit();
    const [queued] = await sql<{ soon: boolean }[]>`
      select delete_after < now() + interval '1 minute' as soon
      from copypaste.storage_gc where storage_path = ${path}`;
    expect(queued).toEqual({ soon: true });
  });
});
