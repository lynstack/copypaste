import { HEAVY_TEST_TIMEOUT_MS } from "@copypaste/vitest-config";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
  addFile,
  beginCopy,
  confirmUpload,
  createClip,
  db,
  one,
  registerFile,
  setupMigratedDb,
} from "./test-db.ts";
import { DB_SCHEMA } from "../src/database.ts";
import { MIGRATION_FILES, upSql } from "../src/migration-files.ts";

setupMigratedDb();

/** What the site's files take, summed from both tables as `file_storage_bytes` defines it. */
const DEFINITION = `(select coalesce(sum(size), 0) from clip_files where uploaded)
  + (select coalesce(sum(size), 0) from storage_gc)`;

/** The total kept as it goes and the one summed from the tables, and the rows the total holds. */
const storedBytes = () =>
  one<{ kept: number; summed: number; rows: number }>(
    `select copypaste.file_storage_bytes()::int as kept, (${DEFINITION})::int as summed,
       (select count(*) from stored_bytes)::int as rows`,
  );

const fold = () =>
  one<{ folded: number }>("select copypaste.fold_stored_bytes() as folded").then((r) => r.folded);

/** The rows of `stored_bytes`, oldest first. */
const changes = () =>
  db
    .query<{ bytes: number }>("select bytes::int from stored_bytes order by seq")
    .then(({ rows }) => rows.map((r) => r.bytes));

describe("stored_bytes", () => {
  it("counts every write to the files and the queue as file_storage_bytes defines it", async () => {
    const clipId = await createClip();
    const steps: [string, () => Promise<unknown>][] = [
      ["a pending file and its upload's tombstone", () => addFile(clipId, { uploaded: false })],
      ["a confirmed file", () => addFile(clipId, { size: 40 })],
      ["a registration", () => registerFile(clipId, { maxFiles: 10 })],
      [
        "a confirmation, its size other than declared",
        async () => {
          const { id } = await addFile(clipId, { uploaded: false, size: 70 });
          return confirmUpload(clipId, id, { size: 60 });
        },
      ],
      [
        "a copy begun twice, the tombstone upserted",
        async () => {
          const { id } = await addFile(clipId, { uploaded: false, size: 30 });
          await beginCopy(clipId, id);
          return beginCopy(clipId, id);
        },
      ],
      [
        "a confirmed file removed, its object queued",
        async () => {
          const { id } = await addFile(clipId, { size: 25 });
          return db.query("select copypaste.remove_clip_file_as_authorized($1, false, null, $2)", [
            clipId,
            id,
          ]);
        },
      ],
      [
        "an object queued again bigger, by the trigger's upsert",
        async () => {
          const { id, storage_path } = await addFile(clipId, { size: 90 });
          await db.query("insert into storage_gc (storage_path, size) values ($1, 5)", [
            storage_path,
          ]);
          return db.query("delete from clip_files where id = $1", [id]);
        },
      ],
      [
        "objects claimed, postponed and forgotten",
        async () => {
          await db.query("update storage_gc set delete_after = now() - interval '1 second'");
          const { paths } = await one<{ paths: string[] }>(
            "select copypaste.claim_due_storage_objects(3) as paths",
          );
          await db.query("select copypaste.postpone_storage_objects($1, 60)", [paths]);
          return db.query("select copypaste.forget_storage_objects($1)", [paths.slice(1)]);
        },
      ],
      [
        "the clip deleted, its files cascaded",
        () => db.query("select copypaste.delete_clip($1)", [clipId]),
      ],
      // Counted before the cleanup corrects the count: the deletion above already checked it.
      [
        "expired file rows reclaimed",
        async () => {
          const other = await createClip();
          await addFile(other, { age: "100 days", size: 15 });
          return db.query("select copypaste.reclaim_expired()");
        },
      ],
      ["the queue truncated", () => db.exec("truncate storage_gc")],
    ];
    for (const [step, write] of steps) {
      await write();
      const { kept, summed } = await storedBytes();
      expect({ step, kept }).toEqual({ step, kept: summed });
    }
    expect((await storedBytes()).summed).toBe(0);
  });

  it("adds no row for a statement that changes nothing it counts", async () => {
    const clipId = await createClip();
    await addFile(clipId, { uploaded: false });
    const before = await changes();
    await db.query("update storage_gc set claimed_at = now()");
    await db.query("update clip_files set name = 'g'");
    await db.query("delete from storage_gc where false");
    expect(await changes()).toEqual(before);
  });

  it("adds one row for a statement over many rows", async () => {
    const clipId = await createClip();
    await db.query(
      `insert into storage_gc (storage_path, size)
       select $1::text || '/' || n, n from generate_series(1, 4) n`,
      [clipId],
    );
    expect(await changes()).toEqual([10]);
    await db.query("delete from storage_gc");
    expect(await changes()).toEqual([10, -10]);
  });
});

describe("correct_stored_bytes", () => {
  it.each([
    { when: "nothing bypassed the triggers", bypass: "select 1", lacking: 0 },
    {
      when: "rows were written with the triggers disabled",
      bypass: `alter table storage_gc disable trigger user;
        insert into storage_gc (storage_path, size) values ('x', 70);
        alter table storage_gc enable trigger user`,
      lacking: 70,
    },
    {
      when: "the count holds what the tables don't",
      bypass: "insert into stored_bytes (bytes) values (25)",
      lacking: -25,
    },
  ])("adds what the count lacks when $when: $lacking", async ({ bypass, lacking }) => {
    const clipId = await createClip();
    await addFile(clipId, { uploaded: false, size: 30 });
    await db.exec(bypass);
    const { added } = await one<{ added: number }>(
      "select copypaste.correct_stored_bytes()::int as added",
    );
    expect(added).toBe(lacking);
    const { kept, summed } = await storedBytes();
    expect(kept).toBe(summed);
  });

  it("is what a truncation corrects with, the other table's count kept", async () => {
    const clipId = await createClip();
    await addFile(clipId, { size: 40 });
    await addFile(clipId, { uploaded: false, size: 30 });
    await db.exec("truncate storage_gc");
    expect(await storedBytes()).toMatchObject({ kept: 40, summed: 40 });
  });

  it("is what reclaim_expired corrects with", async () => {
    await db.query("insert into stored_bytes (bytes) values (25)");
    await db.query("select copypaste.reclaim_expired()");
    const { kept, summed } = await storedBytes();
    expect(kept).toBe(summed);
  });
});

describe("fold_stored_bytes", () => {
  const add = (...bytes: number[]) =>
    db.query("insert into stored_bytes (bytes) select unnest($1::bigint[])", [bytes]);

  it.each([
    { when: "several rows", rows: [5, 7, -2], folded: 3, after: [10] },
    { when: "one row", rows: [5], folded: 0, after: [5] },
    { when: "no row", rows: [], folded: 0, after: [] },
    { when: "rows summing to nothing", rows: [5, -5], folded: 2, after: [] },
  ])("replaces $when by their sum: $after", async ({ rows, folded, after }) => {
    await add(...rows);
    expect(await fold()).toBe(folded);
    expect(await changes()).toEqual(after);
  });

  it("is what a registration under the site's room folds, before it counts", async () => {
    const clipId = await createClip();
    await add(1000, 2000, -500);
    // 2500 counted, a 5-byte file: room for exactly it, and not a byte more.
    expect(await registerFile(clipId, { maxStoredBytes: 2504 })).toBe("storageFull");
    expect(await registerFile(clipId, { maxStoredBytes: 2505 })).toBe("ok");
    // The fold's row, then the upload's tombstone the registration queued.
    expect(await changes()).toEqual([2500, 5]);
  });

  it("is what reclaim_expired folds too", async () => {
    for (const size of [1, 2, 3]) {
      await db.query("insert into storage_gc (storage_path, size) values ($1, $2)", [
        `queued/${size}`,
        size,
      ]);
    }
    await db.query("select copypaste.reclaim_expired()");
    expect(await changes()).toEqual([6]);
  });
});

describe("site_reads", () => {
  const ADDRESS = "203.0.113.7";

  /**
   * Sends a JSON string of `bytes` bytes, its quotes among them, from `address` as `as`, on a site
   * whose day is `site` (null: none).
   */
  const send = (
    address: string,
    bytes: number,
    as: string,
    day: number | null = 1000,
    site: number | null = 1_000_000,
  ) =>
    db.query("select copypaste.spend_read_budget($1::jsonb, to_jsonb($2::text), $3)", [
      JSON.stringify({ address, address_bytes: day, site_bytes: site }),
      "x".repeat(bytes - 2),
      as,
    ]);

  /** What the site sent today as kept, and as the addresses' days sum it, each up to `day`. */
  const sentToday = (day: number) =>
    one<{ kept: number; summed: number }>(
      `select coalesce((select sum(bytes) from site_reads where day = current_date), 0)::int
           as kept,
         coalesce((select sum(least(spent, $1)) from address_budgets
           where day = current_date and kind = 'reads'), 0)::int as summed`,
      [day],
    );

  it("counts each address up to its own day, as the addresses' days sum", async () => {
    await send(ADDRESS, 300, "text");
    await send("203.0.113.8", 500, "row");
    // Past its day of 1000 bytes: 700 of these 900 count.
    await send(ADDRESS, 900, "row");
    await send(ADDRESS, 50, "replay");
    await send("2001:db8::1", 100, "text");
    await send("2001:db8::2", 100, "text");
    expect(await sentToday(1000)).toEqual({ kept: 1700, summed: 1700 });
  });

  it("counts every byte of an address with no day of its own", async () => {
    await send(ADDRESS, 40, "replay", null);
    expect(await sentToday(1000)).toEqual({ kept: 40, summed: 40 });
  });

  it("counts on a site with no day of its own, for a day set later", async () => {
    await send(ADDRESS, 300, "text", 1000, null);
    expect(await sentToday(1000)).toEqual({ kept: 300, summed: 300 });
  });

  it("counts nothing a refused read sent", async () => {
    await send(ADDRESS, 900, "text");
    await expect(send(ADDRESS, 200, "text")).rejects.toMatchObject({ code: "PT409" });
    expect(await sentToday(1000)).toEqual({ kept: 900, summed: 900 });
  });

  it("refuses a text read once every address together passed the site's day", async () => {
    await send(ADDRESS, 600, "text", 1000, 1000);
    await send("203.0.113.8", 400, "row", 1000, 1000);
    await expect(send("203.0.113.9", 10, "text", 1000, 1000)).rejects.toMatchObject({
      code: "PT409",
      hint: "siteReadsSpent",
    });
    await send("203.0.113.9", 10, "row", 1000, 1000);
  });

  it("adds an address's reads to one row, of the 16", async () => {
    for (const bytes of [10, 20, 30]) await send(ADDRESS, bytes, "text");
    const { rows } = await db.query<{ shard: number; bytes: number }>(
      "select shard, bytes::int from site_reads",
    );
    expect(rows).toEqual([{ shard: expect.any(Number), bytes: 60 }]);
    const { shards } = await one<{ shards: number[] }>(
      `select array_agg(distinct copypaste.site_reads_shard('203.0.113.' || n, current_date))
         as shards
       from generate_series(1, 200) n`,
    );
    expect([...shards].sort((a, b) => a - b)).toEqual([...Array(16).keys()]);
  });

  it("adds an IPv6 address's reads to its /64's row, as its budget counts them", async () => {
    const { same } = await one<{ same: boolean }>(
      `select copypaste.site_reads_shard('2001:db8::1', current_date)
         = copypaste.site_reads_shard('2001:db8::ffff:1', current_date) as same`,
    );
    expect(same).toBe(true);
  });

  it("counts nothing a read the site refused sent", async () => {
    await send(ADDRESS, 600, "text", 1000, 1000);
    await send("203.0.113.8", 400, "row", 1000, 1000);
    await expect(send("203.0.113.9", 10, "text", 1000, 1000)).rejects.toMatchObject({
      hint: "siteReadsSpent",
    });
    expect(await sentToday(1000)).toEqual({ kept: 1000, summed: 1000 });
  });

  it("is reclaimed with the days gone by", async () => {
    await db.query(`insert into site_reads (day, shard, bytes)
      values (current_date - 1, 0, 5), (current_date, 0, 7)`);
    await db.query("select copypaste.reclaim_expired()");
    const { rows } = await db.query<{ bytes: number }>("select bytes::int from site_reads");
    expect(rows).toEqual([{ bytes: 7 }]);
  });
});

describe("spend_address_budget", () => {
  const spend = (address: string | null, amount: number, limit: number | null) =>
    one<{ total: number | null }>(
      "select copypaste.spend_address_budget($1, 'clips', $2, $3)::int as total",
      [address, amount, limit],
    ).then((r) => r.total);

  it("returns what the address spent of it today, or null when it records nothing", async () => {
    expect(await spend("203.0.113.7", 10, 100)).toBe(10);
    expect(await spend("203.0.113.7", 15, 100)).toBe(25);
    expect(await spend(null, 10, 100)).toBeNull();
    expect(await spend("203.0.113.7", 10, null)).toBeNull();
    expect(await spend("203.0.113.7", 0, 100)).toBeNull();
  });
});

describe("migration 0013", () => {
  it(
    "counts the files and the queue a database already holds",
    async () => {
      const created = new PGlite();
      try {
        const before = MIGRATION_FILES.filter((file) => file < "0013");
        for (const file of before) await created.exec(upSql(file));
        await created.exec(`set search_path to ${DB_SCHEMA}`);
        await created.exec(`
        insert into clips (id, slug, owner_token_hash, expires_at)
          values ('00000000-0000-0000-0000-000000000001', 'a', 'h', now() + interval '1 day');
        insert into clip_files (clip_id, storage_path, name, mime, size, uploaded, confirm_by,
            expires_at)
          values ('00000000-0000-0000-0000-000000000001', 'a/1', 'f', 'text/plain', 40, true,
              now(), now() + interval '1 day'),
            ('00000000-0000-0000-0000-000000000001', 'a/2', 'f', 'text/plain', 99, false,
              now(), null);
        insert into storage_gc (storage_path, size) values ('a/2.upload', 99);
      `);
        for (const file of MIGRATION_FILES.filter((f) => f >= "0013")) {
          await created.exec(upSql(file));
        }
        const { rows } = await created.query<{ kept: number }>(
          "select copypaste.file_storage_bytes()::int as kept",
        );
        expect(rows).toEqual([{ kept: 139 }]);
      } finally {
        await created.close();
      }
    },
    HEAVY_TEST_TIMEOUT_MS,
  );
});
