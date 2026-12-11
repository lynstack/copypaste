import {
  CLIP_ROW_BYTES,
  MAX_PENDING_ENTRIES,
  MAX_PENDING_ENTRY_BYTES,
} from "@copypaste/core/limits";
import { describe, expect, it } from "vitest";
import { giveWriteLink } from "./entry-db.ts";
import { REQUEST_KEY } from "./request-db.ts";
import { createClip, db, one, setupMigratedDb, UPLOAD_WINDOW } from "./test-db.ts";

setupMigratedDb();

const ADDRESS = "203.0.113.7";
/** The refusal `spend_address_budget` raises, undoing the write it is part of. */
const SPENT = { code: "PT409", hint: "addressBudgetSpent" };

/** What every address spent of `kind` today together, in bytes. */
const spentOf = (kind: "files" | "clips" | "rewrites") =>
  one<{ bytes: number }>(
    "select coalesce(sum(spent), 0)::int as bytes from address_budgets where kind = $1",
    [kind],
  ).then((r) => r.bytes);

const spend = (address: string | null, kind: string, amount: number, limit: number | null) =>
  db.query("select copypaste.spend_address_budget($1, $2, $3, $4)", [address, kind, amount, limit]);

const versionOf = (clipId: string) =>
  one<{ version: number }>("select version from clips where id = $1", [clipId]).then(
    (r) => r.version,
  );

describe("address_budget_subject", () => {
  const subject = (address: string, day = "2026-01-01") =>
    one<{ subject: string }>(
      "select encode(copypaste.address_budget_subject($1, $2::date), 'hex') as subject",
      [address, day],
    ).then((r) => r.subject);

  it.each([
    ["an IPv4 address and its neighbor", "203.0.113.7", "203.0.113.8", false],
    ["an IPv4 address written twice", "203.0.113.7", "203.0.113.7", true],
    ["two addresses of one IPv6 /64", "2001:db8:1:2::1", "2001:db8:1:2:ffff::9", true],
    ["an IPv6 address written two ways", "2001:db8:1:2::1", "2001:0DB8:0001:0002:0::1", true],
    ["addresses of two IPv6 /64s", "2001:db8:1:2::1", "2001:db8:1:3::1", false],
  ])("gives %s one budget: %s, %s", async (_case, one, other, same) => {
    expect((await subject(one)) === (await subject(other))).toBe(same);
  });

  it("gives an address another budget each day", async () => {
    expect(await subject(ADDRESS, "2026-01-01")).not.toBe(await subject(ADDRESS, "2026-01-02"));
  });

  it("is a hash, which holds no address as it is", async () => {
    expect(await subject(ADDRESS)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses text that is no address", async () => {
    await expect(subject("not-an-address")).rejects.toMatchObject({ code: "22P02" });
  });
});

describe("spend_address_budget", () => {
  it("spends up to the limit, and refuses a byte more, keeping what was spent", async () => {
    await spend(ADDRESS, "clips", 60, 100);
    await spend(ADDRESS, "clips", 40, 100);
    expect(await spentOf("clips")).toBe(100);
    await expect(spend(ADDRESS, "clips", 1, 100)).rejects.toMatchObject(SPENT);
    expect(await spentOf("clips")).toBe(100);
  });

  it("refuses a first spend larger than the limit, spending nothing", async () => {
    await expect(spend(ADDRESS, "files", 101, 100)).rejects.toMatchObject(SPENT);
    expect(await spentOf("files")).toBe(0);
  });

  it("keeps each kind, each address and each day apart", async () => {
    await db.query(
      `insert into address_budgets (day, subject, kind, spent)
       values (current_date - 1, copypaste.address_budget_subject($1, current_date), 'clips', 100)`,
      [ADDRESS],
    );
    await spend(ADDRESS, "clips", 100, 100);
    await spend(ADDRESS, "files", 100, 100);
    await spend("203.0.113.8", "clips", 100, 100);
    expect(await one("select count(*)::int as n from address_budgets")).toEqual({ n: 4 });
  });

  it("holds the addresses of one IPv6 /64 to one budget", async () => {
    await spend("2001:db8:1:2::1", "clips", 100, 100);
    await expect(spend("2001:db8:1:2::2", "clips", 1, 100)).rejects.toMatchObject(SPENT);
  });

  it.each([
    ["no address", null, 50, 100],
    ["a kind the host holds no address to", ADDRESS, 50, null],
    ["nothing to spend", ADDRESS, 0, 100],
    ["a write that left its clip smaller", ADDRESS, -50, 100],
  ])("spends nothing for %s", async (_case, address, amount, limit) => {
    await spend(address, "clips", amount, limit);
    expect(await one("select count(*)::int as n from address_budgets")).toEqual({ n: 0 });
  });

  it("takes only the kinds it knows", async () => {
    await expect(spend(ADDRESS, "other", 1, 100)).rejects.toMatchObject({ code: "23514" });
  });
});

describe("clip_change_growth", () => {
  const growth = (clipId: string, change: object, version = 1) =>
    one<{ bytes: number | null }>(
      "select copypaste.clip_change_growth($1, $2, $3::jsonb)::int as bytes",
      [clipId, version, JSON.stringify(change)],
    ).then((r) => r.bytes);

  const clipHolding = async () => {
    const clipId = await createClip();
    await db.query(
      `update clips set content = '12345', crdt_state = '1234567', crdt_snapshot = '123'
       where id = $1`,
      [clipId],
    );
    return clipId;
  };

  it.each([
    ["longer text", { content: "1234567890" }, 5],
    ["shorter text", { content: "1" }, -4],
    ["text counted in bytes, not characters", { content: "ééééé" }, 5],
    ["a longer state", { crdt_state: "123456789" }, 2],
    ["a state dropped", { crdt_state: null }, -7],
    ["a longer snapshot", { crdt_snapshot: "12345" }, 2],
    ["a snapshot dropped", { crdt_snapshot: null }, -3],
    ["each of them at once", { content: "123456", crdt_state: "12345678", crdt_snapshot: "" }, -1],
    ["a setting alone", { burn_after_read: true, burn_version: 1 }, 0],
  ])("counts %s", async (_case, change, bytes) => {
    expect(await growth(await clipHolding(), change)).toBe(bytes);
  });

  it("counts off the updates the change folds, and no later one", async () => {
    const clipId = await clipHolding();
    await db.query("update clips set version = 3 where id = $1", [clipId]);
    await db.query(
      `insert into clip_updates (clip_id, seq, crdt_update)
       values ($1, 2, '1234'), ($1, 3, '12'), ($1, 4, '1')`,
      [clipId],
    );
    const fold = { content: "1234567890", snapshot_version: 3 };
    expect(await growth(clipId, fold, 3)).toBe(5 - 4 - 2);
    expect(await growth(clipId, { content: "1234567890" }, 3)).toBe(5);
  });

  it("is null for a clip at another version, or gone", async () => {
    expect(await growth(await clipHolding(), { content: "1" }, 2)).toBeNull();
    expect(await growth(crypto.randomUUID(), { content: "1" })).toBeNull();
  });
});

describe("clip_change_written", () => {
  const written = (change: object) =>
    one<{ bytes: number }>("select copypaste.clip_change_written($1::jsonb)::int as bytes", [
      JSON.stringify(change),
    ]).then((r) => r.bytes);

  it.each([
    ["text, in bytes and not characters", { content: "ééééé" }, 10],
    ["a state", { crdt_state: "1234567" }, 7],
    ["a snapshot", { crdt_snapshot: "123" }, 3],
    ["each of them at once", { content: "12345", crdt_state: "1234567", crdt_snapshot: "123" }, 15],
    ["a state and a snapshot dropped", { content: "1", crdt_state: null, crdt_snapshot: null }, 1],
    ["a setting alone", { burn_after_read: true, last_save_id: REQUEST_KEY }, 0],
  ])("counts %s", async (_case, change, bytes) => {
    expect(await written(change)).toBe(bytes);
  });
});

describe("create_clip", () => {
  type Budget = { address?: string | null; bytes?: number; maxDatabaseBytes?: string };
  const create = (
    slug: string,
    text: { content?: string; state?: string; snapshot?: string },
    budget: Budget,
  ) =>
    one<{ made: { id: string } | null }>(
      `select copypaste.create_clip($1, $2, $3, $6, null, false, null, null, null, false, 'hash',
         now() + interval '15 minutes', p_address => $4, p_address_bytes => $5,
         p_max_database_bytes => ${budget.maxDatabaseBytes ?? "null"}) as made`,
      [
        slug,
        text.content ?? "",
        text.state ?? null,
        budget.address ?? null,
        budget.bytes ?? null,
        text.snapshot ?? null,
      ],
    ).then((r) => r.made);

  const clips = () => one<{ n: number }>("select count(*)::int as n from clips").then((r) => r.n);

  it.each([
    ["its text", { content: "12345" }, 5],
    ["its state", { state: "1234567" }, 7],
    ["its snapshot", { state: "1234567", snapshot: "123" }, 10],
    ["all of them", { content: "12345", state: "1234567", snapshot: "123" }, 15],
  ])("spends %s, and its row, from its address's budget", async (_case, text, bytes) => {
    const budget = { address: ADDRESS, bytes: CLIP_ROW_BYTES + bytes };
    expect(await create("made", text, budget)).not.toBeNull();
    expect(await spentOf("clips")).toBe(CLIP_ROW_BYTES + bytes);
  });

  it("makes no clip past its address's budget", async () => {
    const budget = { address: ADDRESS, bytes: CLIP_ROW_BYTES + 11 };
    await expect(
      create("refused", { content: "12345", state: "1234567" }, budget),
    ).rejects.toMatchObject(SPENT);
    expect(await clips()).toBe(0);
    expect(await spentOf("clips")).toBe(0);
  });

  it("spends nothing for a request without an address", async () => {
    expect(await create("made", { content: "12345" }, { bytes: 1 })).not.toBeNull();
    expect(await spentOf("clips")).toBe(0);
  });

  it("makes no clip in a database as large as it may get", async () => {
    await expect(
      create("refused", {}, { maxDatabaseBytes: "copypaste.database_size_bytes()" }),
    ).rejects.toMatchObject({ code: "PT409", hint: "siteFull" });
    expect(await clips()).toBe(0);
  });

  it("makes one in a database a byte smaller than that, or with no limit named", async () => {
    const below = { maxDatabaseBytes: "copypaste.database_size_bytes() + 1" };
    expect(await create("below", {}, below)).not.toBeNull();
    expect(await create("unlimited", {}, {})).not.toBeNull();
  });

  it("says a name is taken before anything else, spending nothing", async () => {
    await create("taken", {}, {});
    const full = { address: ADDRESS, bytes: 1, maxDatabaseBytes: "1" };
    expect(await create("taken", { content: "12345" }, full)).toBeNull();
    expect(await spentOf("clips")).toBe(0);
  });
});

describe("update_clip_at_version", () => {
  const update = (clipId: string, change: object, bytes: number, version = 1) =>
    one<{ clip: object | null }>(
      `select copypaste.update_clip_at_version($1, $2, $3::jsonb, p_address => $4,
         p_address_bytes => $5) as clip`,
      [clipId, version, JSON.stringify(change), ADDRESS, bytes],
    ).then((r) => r.clip);

  it("spends what the change adds to the clip, up to its address's budget", async () => {
    const clipId = await createClip();
    expect(await update(clipId, { content: "12345" }, 5)).not.toBeNull();
    expect(await spentOf("clips")).toBe(5);
  });

  it("changes nothing past the budget", async () => {
    const clipId = await createClip();
    await expect(update(clipId, { content: "12345" }, 4)).rejects.toMatchObject(SPENT);
    expect(await versionOf(clipId)).toBe(1);
    expect(await one("select content from clips where id = $1", [clipId])).toEqual({ content: "" });
  });

  it("spends nothing for a change that leaves the clip no larger, its budget spent or not", async () => {
    const clipId = await createClip();
    await update(clipId, { content: "12345" }, 5);
    expect(await update(clipId, { content: "54321" }, 5, 2)).not.toBeNull();
    expect(await update(clipId, { content: "1", expiry_version: 1 }, 5, 3)).not.toBeNull();
    expect(await spentOf("clips")).toBe(5);
  });

  it("spends nothing on a clip at another version", async () => {
    const clipId = await createClip();
    expect(await update(clipId, { content: "12345" }, 100, 2)).toBeNull();
    expect(await spentOf("clips")).toBe(0);
    expect(await spentOf("rewrites")).toBe(0);
  });

  /** A save of `content`, its address held to `bytes` of whole saves a day. */
  const rewrite = (clipId: string, content: string, bytes: number, version: number) =>
    db.query(
      `select copypaste.update_clip_at_version($1, $2, $3::jsonb, p_address => $4,
         p_address_bytes => 1000, p_address_rewrite_bytes => $5)`,
      [clipId, version, JSON.stringify({ content }), ADDRESS, bytes],
    );

  it("spends all the text it writes from its address's day of whole saves", async () => {
    const clipId = await createClip();
    await rewrite(clipId, "12345", 13, 1);
    await rewrite(clipId, "54321", 13, 2);
    await rewrite(clipId, "123", 13, 3);
    expect(await spentOf("rewrites")).toBe(13);
    expect(await spentOf("clips")).toBe(5);
  });

  it("changes nothing past that day, even to make the clip smaller, and spends nothing", async () => {
    const clipId = await createClip();
    await rewrite(clipId, "12345", 5, 1);
    await expect(rewrite(clipId, "1", 5, 2)).rejects.toMatchObject(SPENT);
    expect(await one("select content, version from clips where id = $1", [clipId])).toEqual({
      content: "12345",
      version: 2,
    });
    expect(await spentOf("rewrites")).toBe(5);
  });

  it("keeps no record of a request it refused past the budget", async () => {
    const clipId = await createClip();
    await expect(
      one(
        `select copypaste.update_clip_at_version($1, 1, '{"content": "12345"}'::jsonb, $2, 'save',
           $3, 4)`,
        [clipId, REQUEST_KEY, ADDRESS],
      ),
    ).rejects.toMatchObject(SPENT);
    expect(await one("select count(*)::int as n from clip_requests")).toEqual({ n: 0 });
  });
});

describe("append_clip_update_as_authorized", () => {
  const append = (clipId: string, update: string, bytes: number, after = 1) =>
    one<{ r: { status: string } }>(
      `select copypaste.append_clip_update_as_authorized($1, false, null, $2, $3, 500, 100000,
         p_address => $4, p_address_bytes => $5) as r`,
      [clipId, after, update, ADDRESS, bytes],
    ).then((r) => r.r.status);

  const updates = (clipId: string) =>
    one<{ n: number }>("select count(*)::int as n from clip_updates where clip_id = $1", [
      clipId,
    ]).then((r) => r.n);

  it("spends the update's bytes, up to its address's budget", async () => {
    const clipId = await createClip();
    expect(await append(clipId, "12345", 5)).toBe("ok");
    expect(await spentOf("clips")).toBe(5);
  });

  it("stores nothing past the budget", async () => {
    const clipId = await createClip();
    await expect(append(clipId, "12345", 4)).rejects.toMatchObject(SPENT);
    expect(await updates(clipId)).toBe(0);
    expect(await versionOf(clipId)).toBe(1);
  });

  it("spends nothing for an update it doesn't store", async () => {
    const clipId = await createClip();
    expect(await append(clipId, "12345", 100, 7)).toBe("behind");
    expect(await spentOf("clips")).toBe(0);
  });

  it("spends nothing for an update the clip's log has no room for", async () => {
    const clipId = await createClip();
    const { r } = await one<{ r: { status: string } }>(
      `select copypaste.append_clip_update_as_authorized($1, false, null, 1, '12345', 0, 100000,
         p_address => $2, p_address_bytes => 100) as r`,
      [clipId, ADDRESS],
    );
    expect(r.status).toBe("full");
    expect(await spentOf("clips")).toBe(0);
  });
});

describe("send_clip_entry_as_authorized", () => {
  const send = (clipId: string, linkId: string, entry: string, bytes: number, max: number) =>
    one<{ r: { status: string } }>(
      `select copypaste.send_clip_entry_as_authorized($1, false, null, $2, $3, $4, $5,
         p_address => $6, p_address_bytes => $7) as r`,
      [clipId, linkId, entry, max, MAX_PENDING_ENTRY_BYTES, ADDRESS, bytes],
    ).then((r) => r.r.status);

  const entries = (clipId: string) =>
    one<{ n: number }>("select count(*)::int as n from clip_entries where clip_id = $1", [
      clipId,
    ]).then((r) => r.n);

  it("spends the entry's bytes, up to its address's budget", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    expect(await send(clipId, linkId, "12345", 5, MAX_PENDING_ENTRIES)).toBe("ok");
    expect(await spentOf("clips")).toBe(5);
  });

  it("stores nothing past the budget", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    await expect(send(clipId, linkId, "12345", 4, MAX_PENDING_ENTRIES)).rejects.toMatchObject(
      SPENT,
    );
    expect(await entries(clipId)).toBe(0);
  });

  it("spends nothing for an entry the clip has no room for", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    expect(await send(clipId, linkId, "12345", 100, 0)).toBe("full");
    expect(await spentOf("clips")).toBe(0);
  });
});

describe("rekey_clip_as_authorized", () => {
  const TEXT = { content: "12345", crdt_state: null, crdt_snapshot: null, last_save_id: null };
  const WRITE_LINK = {
    link_id: "77777777-7777-4777-8777-777777777777",
    kind: "write",
    token_hash: "a".repeat(64),
    secret: "AbC_-9xyzXYZ0123456789",
    read_slot: null,
    entry_key_mac: null,
  };
  /** Rekeys the unencrypted clip to no key, as its text is saved whole, replacing `links`. */
  const rekey = async (clipId: string, bytes: number, links: object[] = [], rewriteBytes = 1000) =>
    one<{ r: { status: string } }>(
      `select copypaste.rekey_clip_as_authorized($1, false, $2, null, '{}', $3::jsonb, null, null,
         null, null, $4::jsonb, p_address => $5, p_address_bytes => $6,
         p_address_rewrite_bytes => $7) as r`,
      [
        clipId,
        await versionOf(clipId),
        JSON.stringify(TEXT),
        JSON.stringify(links),
        ADDRESS,
        bytes,
        rewriteBytes,
      ],
    ).then((r) => r.r.status);

  it("spends what its text adds to the clip, up to its address's budget", async () => {
    const clipId = await createClip();
    expect(await rekey(clipId, 5)).toBe("ok");
    expect(await spentOf("clips")).toBe(5);
  });

  it("spends the text it writes from its address's day of whole saves, up to it", async () => {
    const clipId = await createClip();
    await expect(rekey(clipId, 5, [], 4)).rejects.toMatchObject(SPENT);
    expect(await rekey(clipId, 5, [], 5)).toBe("ok");
    expect(await spentOf("rewrites")).toBe(5);
  });

  it("counts off the updates its text folds", async () => {
    const clipId = await createClip();
    await db.query(
      "insert into clip_updates (clip_id, seq, crdt_update) values ($1, 1, '1234567')",
      [clipId],
    );
    // Five bytes of text in place of seven of updates: nothing more is stored.
    expect(await rekey(clipId, 0)).toBe("ok");
    expect(await spentOf("clips")).toBe(0);
  });

  it("undoes the whole rekey past the budget", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    const version = await versionOf(clipId);
    await expect(rekey(clipId, 4, [WRITE_LINK])).rejects.toMatchObject(SPENT);
    // Its link, which the rekey replaces after it wrote the text, is as it was.
    expect(
      await one<{ links: string[] }>(
        "select array_agg(link_id::text) as links from clip_links where clip_id = $1",
        [clipId],
      ),
    ).toEqual({ links: [linkId] });
    expect(await versionOf(clipId)).toBe(version);
  });

  it("replaces the links within the budget", async () => {
    const clipId = await createClip();
    await giveWriteLink(clipId);
    expect(await rekey(clipId, 5, [WRITE_LINK])).toBe("ok");
    expect(
      await one("select array_agg(link_id::text) as links from clip_links where clip_id = $1", [
        clipId,
      ]),
    ).toEqual({ links: [WRITE_LINK.link_id] });
  });
});

describe("register_clip_file_as_authorized", () => {
  const NAME = "a-name.txt";
  const MIME = "text/plain";
  const ROWS = CLIP_ROW_BYTES + NAME.length + MIME.length;
  type Budget = {
    files?: number;
    rows?: number;
    maxStoredBytes?: number | null;
    key?: string | null;
  };
  const register = (clipId: string, budget: Budget = {}, address: string | null = ADDRESS) => {
    const fileId = crypto.randomUUID();
    return one<{ result: string }>(
      `select copypaste.register_clip_file_as_authorized($1::uuid, false, $2::uuid,
         $1::text || '/' || $2::text, $1::text || '/' || $2::text || '.upload', $3, $4, 50, 10,
         '15 minutes'::interval, now() + interval '30 minutes', $5::interval, null, null, $6,
         $7::uuid, $8, $9, $10) as result`,
      [
        clipId,
        fileId,
        NAME,
        MIME,
        UPLOAD_WINDOW,
        budget.maxStoredBytes === undefined ? 1_000_000 : budget.maxStoredBytes,
        budget.key ?? null,
        address,
        budget.files ?? 1_000_000,
        budget.rows ?? 1_000_000,
      ],
    ).then((r) => r.result);
  };

  const registered = () =>
    one<{ files: number; queued: number }>(
      `select (select count(*)::int from clip_files) as files,
         (select count(*)::int from storage_gc) as queued`,
    );

  it("spends the file's size of its address's uploads, and its rows of what clips store", async () => {
    const clipId = await createClip();
    expect(await register(clipId, { files: 50, rows: ROWS })).toBe("ok");
    expect(await spentOf("files")).toBe(50);
    expect(await spentOf("clips")).toBe(ROWS);
  });

  it.each([
    ["its day of uploads", { files: 49, rows: ROWS }],
    ["its day of what clips store", { files: 50, rows: ROWS - 1 }],
  ])("registers nothing past %s", async (_case, budget) => {
    const clipId = await createClip();
    await expect(register(clipId, budget)).rejects.toMatchObject(SPENT);
    expect(await registered()).toEqual({ files: 0, queued: 0 });
    expect(await spentOf("files")).toBe(0);
    expect(await spentOf("clips")).toBe(0);
  });

  it("spends nothing for a file the site has no room for", async () => {
    const clipId = await createClip();
    expect(await register(clipId, { maxStoredBytes: 49 })).toBe("storageFull");
    expect(await spentOf("files")).toBe(0);
    expect(await spentOf("clips")).toBe(0);
  });

  it("registers a file whatever the site holds, with no limit on it", async () => {
    const clipId = await createClip();
    await db.query(
      `insert into storage_gc (storage_path, delete_after, size) values ('held', now(), $1)`,
      [Number.MAX_SAFE_INTEGER],
    );
    expect(await register(clipId, { maxStoredBytes: 1_000_000 })).toBe("storageFull");
    expect(await register(clipId, { maxStoredBytes: null })).toBe("ok");
  });

  it("spends once for a request sent again", async () => {
    const clipId = await createClip();
    expect(await register(clipId, { key: REQUEST_KEY })).toBe("ok");
    expect(await register(clipId, { key: REQUEST_KEY })).toBe("replayed");
    expect(await spentOf("files")).toBe(50);
  });

  it("spends nothing for a request without an address", async () => {
    const clipId = await createClip();
    expect(await register(clipId, { files: 1, rows: 1 }, null)).toBe("ok");
    expect(await one("select count(*)::int as n from address_budgets")).toEqual({ n: 0 });
  });
});

describe("reclaim_expired", () => {
  it("deletes the budgets of days gone by, and keeps today's", async () => {
    await spend(ADDRESS, "clips", 5, 100);
    await db.query(
      `insert into address_budgets (day, subject, kind, spent)
       values (current_date - 1, '\\x00', 'clips', 5), (current_date - 9, '\\x00', 'files', 5)`,
    );
    await db.query("select copypaste.reclaim_expired()");
    expect(
      await one("select count(*)::int as n, min(day) = current_date as today from address_budgets"),
    ).toEqual({ n: 1, today: true });
  });
});
