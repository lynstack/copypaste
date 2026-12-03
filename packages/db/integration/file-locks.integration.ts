import type postgres from "postgres";
import { describe, expect, it } from "vitest";
import { makeClip, session, sql, waitsOnLock, withoutWaiting, type Session } from "./live-db.ts";
import { ENTRY_KEY, keySlot, PROOF_HASH, WRAPPED_KEY } from "../tests/test-db.ts";

/**
 * The locks a file's writes take against each other, the cleanup's and a clip's change or new
 * key, as ./row-locks.integration.ts checks them: a session holds the first transaction open, the
 * test sees the second wait on its lock, commits the first, and checks what the second decided.
 */

/**
 * Registers a file of 5 bytes, within `maxFiles` of the clip and `maxStoredBytes` of the site,
 * under the clip key `keyId` with its key wrapped (null: an unencrypted clip's file).
 */
const register = (
  run: Session["run"],
  clipId: string,
  maxFiles: number,
  maxStoredBytes = 1_000_000_000_000,
  keyId: string | null = null,
) => {
  const fileId = crypto.randomUUID();
  const wrappedKey = keyId === null ? null : WRAPPED_KEY;
  return run<{ result: string }[]>`
    select copypaste.register_clip_file_as_authorized(
      ${clipId}, false, ${fileId}, ${`${clipId}/${fileId}`}, ${`${clipId}/${fileId}.upload`},
      'n', 'text/plain', 5, ${maxFiles},
      interval '15 minutes', now() + interval '30 minutes', interval '24 hours', ${keyId},
      ${wrappedKey}, ${maxStoredBytes}, null
    ) as result`.then(([row]) => row?.result);
};

const TEXT = { content: "sealed", crdt_state: null, crdt_snapshot: null, last_save_id: null };

/**
 * Gives the clip at `version` under `from` (null: unencrypted) the key `to` with one slot and no
 * file (rekey_clip_as_authorized): its status.
 */
const rekey = (
  run: Session["run"] | typeof sql,
  clipId: string,
  version: number,
  from: string | null,
  to: string,
) =>
  run<{ r: { status: string } }[]>`
    select copypaste.rekey_clip_as_authorized(
      ${clipId}, false, ${version}, ${from},
      (select coalesce(array_agg(slot_id), '{}') from copypaste.clip_key_slots
        where clip_id = ${clipId}),
      ${sql.json(TEXT)}, ${to},
      ${PROOF_HASH}, ${sql.json([keySlot("link")])}, '{}'::jsonb, '[]'::jsonb, null,
      ${sql.json(ENTRY_KEY)}
    ) as r`.then(([row]) => row?.r.status);

/**
 * A pending upload still within its deadline, and the copy a confirmation began of it (`path`),
 * whose tombstone is due, as at the moment its deadline passes while the confirmation runs.
 */
async function pendingUploadDue() {
  const clipId = await makeClip();
  const fileId = crypto.randomUUID();
  const path = `${clipId}/${fileId}.${crypto.randomUUID()}`;
  await sql`
    insert into copypaste.clip_files (id, clip_id, storage_path, name, mime, size, confirm_by)
    values (${fileId}, ${clipId}, ${`${clipId}/${fileId}`}, 'f', 'text/plain', 5,
            now() + interval '1 minute')`;
  await sql`insert into copypaste.storage_gc values (${path}, now() - interval '1 second')`;
  return { clipId, fileId, path };
}

const claim = (run: Session["run"] | postgres.TransactionSql) =>
  run<{ paths: string[] }[]>`select copypaste.claim_due_storage_objects(1000) as paths`.then(
    ([row]) => row?.paths ?? [],
  );

const confirmAs = (run: Session["run"], clipId: string, fileId: string, copyPath: string) =>
  run<{ r: { status: string } }[]>`
    select copypaste.confirm_clip_file_as_authorized(
      ${clipId}, false, null, ${fileId}, ${copyPath}, 5, 7
    ) as r`.then(([row]) => row?.r.status);

describe("a file's writes under their locks", () => {
  it("two registrations never both pass the file limit", async () => {
    const clipId = await makeClip();
    const first = await session();
    const second = await session();
    expect(await register(first.run, clipId, 1)).toBe("ok");
    const waiting = register(second.run, clipId, 1);
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe("full");
    await second.commit();
    const [files] = await sql<{ n: number }[]>`
      select count(*)::int as n from copypaste.clip_files where clip_id = ${clipId}`;
    expect(files?.n).toBe(1);
  });

  it("two registrations to two clips never both pass the site's file storage", async () => {
    // Each takes its own clip's lock: only the site's lock orders them.
    const [one, other] = [await makeClip(), await makeClip()];
    const [held] = await sql<{ bytes: number }[]>`
      select copypaste.file_storage_bytes()::int as bytes`;
    const roomForOne = (held?.bytes ?? 0) + 5;
    const first = await session();
    const second = await session();
    expect(await register(first.run, one, 10, roomForOne)).toBe("ok");
    const waiting = register(second.run, other, 10, roomForOne);
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe("storageFull");
    await second.commit();
    const [files] = await sql<{ n: number }[]>`
      select count(*)::int as n from copypaste.clip_files where clip_id = ${other}`;
    expect(files?.n).toBe(0);
  });

  it("an encryption change waits for a registration, then sees the file it made", async () => {
    const clipId = await makeClip();
    const first = await session();
    const second = await session();
    expect(await register(first.run, clipId, 10)).toBe("ok");
    // Naming no file, as the clip had none when it was asked.
    const waiting = rekey(second.run, clipId, 1, null, "key-1");
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe("filesChanged");
    await second.rollback();
  });

  it("a registration waiting on a new key of an encrypted clip is refused its old key", async () => {
    const clipId = await makeClip();
    expect(await rekey(sql, clipId, 1, null, "key-1")).toBe("ok");
    const first = await session();
    const second = await session();
    expect(await rekey(first.run, clipId, 2, "key-1", "key-2")).toBe("ok");
    const waiting = register(second.run, clipId, 10, undefined, "key-1");
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe("encryption");
    await second.commit();
    const [files] = await sql<{ n: number }[]>`
      select count(*)::int as n from copypaste.clip_files where clip_id = ${clipId}`;
    expect(files?.n).toBe(0);
  });

  it("a delete authorized under the old key, waiting on a new key, deletes nothing", async () => {
    const clipId = await makeClip();
    expect(await rekey(sql, clipId, 1, null, "key-1")).toBe("ok");
    const first = await session();
    const second = await session();
    expect(await rekey(first.run, clipId, 2, "key-1", "key-2")).toBe("ok");
    const waiting = second.run<{ r: { status: string } }[]>`
      select copypaste.delete_clip_as_authorized(${clipId}, false, 'key-1', now()) as r`;
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect((await waiting)[0]?.r).toEqual({ status: "changed" });
    await second.commit();
    const [clip] = await sql<{ key_id: string }[]>`
      select key_id from copypaste.clips where id = ${clipId}`;
    expect(clip).toEqual({ key_id: "key-2" });
  });

  it("a new key waiting on a registration is refused for the file it left out", async () => {
    const clipId = await makeClip();
    expect(await rekey(sql, clipId, 1, null, "key-1")).toBe("ok");
    const first = await session();
    const second = await session();
    expect(await register(first.run, clipId, 10, undefined, "key-1")).toBe("ok");
    const waiting = rekey(second.run, clipId, 2, "key-1", "key-2");
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe("filesChanged");
    await second.commit();
    const [clip] = await sql<{ key_id: string }[]>`
      select key_id from copypaste.clips where id = ${clipId}`;
    expect(clip).toEqual({ key_id: "key-1" });
  });

  it("a confirm waiting on the cleanup's claim of its tombstone refuses the upload", async () => {
    // Its deadline passed after the confirm began: the claimed object is being deleted.
    const { clipId, fileId, path } = await pendingUploadDue();
    const cleanup = await session();
    expect(await claim(cleanup.run)).toContain(path);
    const confirm = await session();
    const waiting = confirmAs(confirm.run, clipId, fileId, path);
    await waitsOnLock(confirm.pid, waiting);
    await cleanup.commit();
    expect(await waiting).toBe("expired");
    await confirm.commit();
    const [file] = await sql<{ uploaded: boolean }[]>`
      select uploaded from copypaste.clip_files where id = ${fileId}`;
    expect(file).toEqual({ uploaded: false });
  });

  it("a confirmation waiting on another's keeps the key the first recorded", async () => {
    // Each copied the upload to a key of its own; the second's copy must not become the file.
    const clipId = await makeClip();
    const fileId = crypto.randomUUID();
    const base = `${clipId}/${fileId}`;
    await sql`
      insert into copypaste.clip_files (id, clip_id, storage_path, name, mime, size, confirm_by)
      values (${fileId}, ${clipId}, ${base}, 'f', 'text/plain', 5, now() + interval '30 minutes')`;
    const first = `${base}.${crypto.randomUUID()}`;
    const second = `${base}.${crypto.randomUUID()}`;
    for (const copy of [first, second]) {
      await sql`select copypaste.begin_clip_file_copy_as_authorized(
        ${clipId}, false, null, ${fileId}, ${copy}, '1 hour')`;
    }
    const winner = await session();
    expect(await confirmAs(winner.run, clipId, fileId, first)).toBe("ok");
    const racer = await session();
    const waiting = confirmAs(racer.run, clipId, fileId, second);
    await waitsOnLock(racer.pid, waiting);
    await winner.commit();
    expect(await waiting).toBe("ok");
    await racer.commit();
    const [file] = await sql<{ storage_path: string }[]>`
      select storage_path from copypaste.clip_files where id = ${fileId}`;
    expect(file).toEqual({ storage_path: first });
  });

  it("a pending file's removal waiting on a confirmation keeps the file it stored", async () => {
    // The removal's request found the upload too large; a racing confirmation found it fit.
    const clipId = await makeClip();
    const fileId = crypto.randomUUID();
    const base = `${clipId}/${fileId}`;
    await sql`
      insert into copypaste.clip_files (id, clip_id, storage_path, name, mime, size, confirm_by)
      values (${fileId}, ${clipId}, ${base}, 'f', 'text/plain', 5, now() + interval '30 minutes')`;
    const copy = `${base}.${crypto.randomUUID()}`;
    await sql`select copypaste.begin_clip_file_copy_as_authorized(
      ${clipId}, false, null, ${fileId}, ${copy}, '1 hour')`;
    const confirm = await session();
    expect(await confirmAs(confirm.run, clipId, fileId, copy)).toBe("ok");
    const removal = await session();
    const waiting = removal.run<{ r: string }[]>`
      select copypaste.remove_pending_clip_file_as_authorized(${clipId}, false, null, ${fileId}) as r`;
    await waitsOnLock(removal.pid, waiting);
    await confirm.commit();
    expect((await waiting)[0]?.r).toBe("confirmed");
    await removal.commit();
    const [file] = await sql<{ storage_path: string; uploaded: boolean }[]>`
      select storage_path, uploaded from copypaste.clip_files where id = ${fileId}`;
    expect(file).toEqual({ storage_path: copy, uploaded: true });
  });

  it("the cleanup's claim passes over a tombstone a confirm holds, waiting for none", async () => {
    const { clipId, fileId, path } = await pendingUploadDue();
    const confirm = await session();
    expect(await confirmAs(confirm.run, clipId, fileId, path)).toBe("ok");
    const claimed = await withoutWaiting(claim);
    expect(claimed).not.toContain(path);
    await confirm.commit();
    const [queued] = await sql`select 1 from copypaste.storage_gc where storage_path = ${path}`;
    expect(queued).toBeUndefined();
  });
});
