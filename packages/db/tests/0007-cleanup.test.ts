import { uploadPathOf } from "@copypaste/core/files";
import { describe, expect, it } from "vitest";
import {
  db,
  one,
  createClip,
  addFile,
  dueAt,
  registerFile,
  setupMigratedDb,
  UPLOAD_WINDOW,
} from "./test-db.ts";

setupMigratedDb();

describe("reclaim_expired", () => {
  it("deletes expired clips only, and drops long-abandoned uploads", async () => {
    const expired = await createClip("now() - interval '1 minute'");
    const active = await createClip();
    const forever = await createClip(null);
    // Past its deadline; each other case of a file the cleanup keeps or drops is in file-functions.
    const stale = await addFile(active, { uploaded: false, age: "2 hours" });
    const fresh = await addFile(active, { uploaded: false });

    expect(await one("select copypaste.reclaim_expired(100) as n")).toEqual({ n: 1 });
    const { rows } = await db.query<{ id: string }>("select id from clips order by id");
    expect(rows.map((r) => r.id).sort()).toEqual([active, forever].sort());
    const files = await db.query<{ id: string }>("select id from clip_files");
    expect(files.rows.map((r) => r.id)).toEqual([fresh.id]);
    expect(stale.id).not.toBe(fresh.id);
    void expired;
  });

  it("deletes an expired file of a clip that lasts, queuing its object at once", async () => {
    const forever = await createClip(null);
    const expired = await addFile(forever, { expiresAt: "now() - interval '1 second'" });
    const kept = await addFile(forever);

    await db.query("select copypaste.reclaim_expired()");
    const files = await db.query<{ id: string }>("select id from clip_files");
    expect(files.rows.map((r) => r.id)).toEqual([kept.id]);
    expect(await one("select count(*)::int as n from clips")).toEqual({ n: 1 });
    expect(await dueAt(expired.storage_path, "now()")).toBe(true);
  });

  // Its deadline (`confirm_by`) as SQL, and whether the claim deletes its upload's object.
  it.each([
    [
      "kept a second before no upload begun by its deadline can land",
      "+ interval '1 second'",
      false,
    ],
    ["deleted once none can", "", true],
  ])("drops an abandoned upload's row, its object %s", async (_, beforeDue, deleted) => {
    const clipId = await createClip();
    const fileId = crypto.randomUUID();
    const confirmBy = `now() - interval '${UPLOAD_WINDOW}' ${beforeDue}`;
    expect(await registerFile(clipId, { fileId, confirmBy })).toBe("ok");
    await db.query("select copypaste.reclaim_expired()");
    expect(await one("select count(*)::int as n from clip_files")).toEqual({ n: 0 });
    const { paths } = await one<{ paths: string[] }>(
      "select copypaste.claim_due_storage_objects(1000) as paths",
    );
    expect(paths).toEqual(deleted ? [uploadPathOf(`${clipId}/${fileId}`)] : []);
  });

  it("respects the batch limit", async () => {
    for (let i = 0; i < 3; i++) await createClip("now() - interval '1 minute'");
    expect(await one("select copypaste.reclaim_expired(2) as n")).toEqual({ n: 2 });
    expect(await one("select copypaste.reclaim_expired(2) as n")).toEqual({ n: 1 });
  });
});

describe("claim_due_storage_objects", () => {
  const claim = (limit: number) =>
    one<{ paths: string[] }>("select copypaste.claim_due_storage_objects($1) as paths", [
      limit,
    ]).then((r) => r.paths.sort());
  const claimed = () =>
    db
      .query<{ storage_path: string }>(
        "select storage_path from storage_gc where claimed_at > now() - interval '1 hour' order by storage_path",
      )
      .then((r) => r.rows.map((row) => row.storage_path));

  it("claims the objects due, oldest first, up to the limit, and none not yet due", async () => {
    await db.query(`insert into storage_gc values
      ('a', now() - interval '2 minutes'), ('b', now() - interval '1 minute'),
      ('c', now() + interval '1 minute')`);
    expect(await claim(1)).toEqual(["a"]);
    expect(await claimed()).toEqual(["a"]);
    expect(await claim(5)).toEqual(["a", "b"]);
    expect(await claimed()).toEqual(["a", "b"]);
  });

  it("claims again an object a cleanup claimed before and failed to delete", async () => {
    await db.query(
      "insert into storage_gc values ('a', now() - interval '1 minute', now() - interval '1 day')",
    );
    expect(await claim(5)).toEqual(["a"]);
    expect(await claimed()).toEqual(["a"]);
  });

  it("claims nothing when nothing is due", async () => {
    expect(await claim(5)).toEqual([]);
  });
});

describe("forget_storage_objects", () => {
  it("forgets the paths it is given, and only those", async () => {
    await db.query("insert into storage_gc values ('a', now()), ('b', now()), ('c', now())");
    expect(
      await one("select copypaste.forget_storage_objects(array['a', 'c', 'missing']) as n"),
    ).toEqual({ n: 2 });
    const { rows } = await db.query<{ storage_path: string }>(
      "select storage_path from storage_gc",
    );
    expect(rows).toEqual([{ storage_path: "b" }]);
  });
});

describe("postpone_storage_objects", () => {
  const dueIn = () =>
    db
      .query<{ storage_path: string; seconds: number }>(
        `select storage_path, round(extract(epoch from delete_after - now()))::int as seconds
         from storage_gc order by storage_path`,
      )
      .then((r) => r.rows.map((row) => [row.storage_path, row.seconds]));

  it("puts off the paths it is given, and only those, behind the objects due", async () => {
    await db.query(`insert into storage_gc values
      ('a', now() - interval '1 day'), ('b', now() - interval '1 minute'), ('c', now())`);
    expect(
      await one("select copypaste.postpone_storage_objects(array['a', 'missing'], 3600) as n"),
    ).toEqual({ n: 1 });
    expect(await dueIn()).toEqual([
      ["a", 3600],
      ["b", -60],
      ["c", 0],
    ]);
    const claimed = await one<{ paths: string[] }>(
      "select copypaste.claim_due_storage_objects(5) as paths",
    );
    expect(claimed.paths.sort()).toEqual(["b", "c"]);
  });

  it("never brings an object due sooner than it was", async () => {
    await db.query("insert into storage_gc values ('a', now() + interval '2 hours')");
    expect(await one("select copypaste.postpone_storage_objects(array['a'], 60) as n")).toEqual({
      n: 1,
    });
    expect(await dueIn()).toEqual([["a", 7200]]);
  });
});

describe("count_due_storage_objects", () => {
  it("counts the objects due, and none not yet due", async () => {
    await db.query(`insert into storage_gc values
      ('a', now() - interval '1 minute'), ('b', now()), ('c', now() + interval '1 minute')`);
    expect(await one("select copypaste.count_due_storage_objects() as n")).toEqual({ n: 2 });
  });
});

describe("database_size_bytes", () => {
  it("is the size of the database the clips are in", async () => {
    expect(
      await one(
        "select copypaste.database_size_bytes() = pg_database_size(current_database()) as same",
      ),
    ).toEqual({ same: true });
  });
});
