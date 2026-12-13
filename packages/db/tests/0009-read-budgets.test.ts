import { beforeEach, describe, expect, it } from "vitest";
import { giveWriteLink } from "./entry-db.ts";
import { addLink, link } from "./link-db.ts";
import { REQUEST_KEY } from "./request-db.ts";
import { createClip, db, one, setupMigratedDb } from "./test-db.ts";

setupMigratedDb();

const ADDRESS = "203.0.113.7";
const OTHER_ADDRESS = "203.0.113.8";
const THIRD_ADDRESS = "203.0.113.9";
/** The refusal of a read past its address's day, and past the site's. */
const SPENT = { code: "PT409", hint: "addressReadsSpent" };
const SITE_SPENT = { code: "PT409", hint: "siteReadsSpent" };
const ROOMY = 1_000_000;

/** `p_reads`, as the API names a request's budgets. */
const readsOf = (bytes: number, site: number | null = null, address = ADDRESS) =>
  JSON.stringify({ address, address_bytes: bytes, site_bytes: site });

const spent = () =>
  one<{ bytes: number }>(
    "select coalesce(sum(spent), 0)::int as bytes from address_budgets where kind = 'reads'",
  ).then((r) => r.bytes);

const slugOf = (id: string) =>
  one<{ slug: string }>("select slug from clips where id = $1", [id]).then((r) => r.slug);

/** The clip every test reads, at version 3, its last two updates past its state. */
let clipId: string;
beforeEach(async () => {
  clipId = await createClip();
  await db.query(
    `update clips set content = '12345', crdt_state = '1234567', crdt_snapshot = '123', version = 3
     where id = $1`,
    [clipId],
  );
  await db.query(
    "insert into clip_updates (clip_id, seq, crdt_update) values ($1, 2, '1234'), ($1, 3, '12')",
    [clipId],
  );
});

/** The bytes `answer`, a function's result, is sent in. */
const sentBytes = (answer: unknown) =>
  one<{ bytes: number }>("select octet_length($1::jsonb::text) as bytes", [
    JSON.stringify(answer),
  ]).then((r) => r.bytes);

describe("spend_read_budget", () => {
  /** Spends a JSON string of `bytes` bytes, its two quotes among them, sent as `as`. */
  const spend = (reads: string | null, bytes: number, as = "text") =>
    db.query("select copypaste.spend_read_budget($1::jsonb, to_jsonb($2::text), $3)", [
      reads,
      "x".repeat(bytes - 2),
      as,
    ]);

  it("spends up to the address's day, and refuses a byte more", async () => {
    await spend(readsOf(100), 97);
    await expect(spend(readsOf(100), 4)).rejects.toMatchObject(SPENT);
    await spend(readsOf(100), 3);
    expect(await spent()).toBe(100);
  });

  it("holds every address together to the site's day", async () => {
    await spend(readsOf(100, 150), 100);
    await spend(readsOf(100, 150, OTHER_ADDRESS), 50);
    await expect(spend(readsOf(100, 150, OTHER_ADDRESS), 3)).rejects.toMatchObject(SITE_SPENT);
    expect(await spent()).toBe(150);
  });

  it("counts toward the site's day neither another kind nor another day", async () => {
    await db.query(
      `insert into address_budgets (day, subject, kind, spent)
       values (current_date - 1, '\\x00', 'reads', 500), (current_date, '\\x00', 'clips', 500)`,
    );
    await spend(readsOf(100, 100), 100);
    await expect(spend(readsOf(200, 100), 3)).rejects.toMatchObject(SITE_SPENT);
  });

  it("counts an answer as JSON writes it, its escapes among it", async () => {
    await db.query("select copypaste.spend_read_budget($1::jsonb, to_jsonb($2::text), 'text')", [
      readsOf(ROOMY),
      "\u0001",
    ]);
    expect(await spent()).toBe('"\\u0001"'.length);
  });

  it("sends a clip without its text up to four times its address's day, whatever the site's", async () => {
    await spend(readsOf(25, 1), 100, "row");
    await expect(spend(readsOf(25, 1), 3, "row")).rejects.toMatchObject(SPENT);
    // Counted with the rest: its text is refused from the day on.
    await expect(spend(readsOf(101), 3)).rejects.toMatchObject(SPENT);
    expect(await spent()).toBe(100);
  });

  it("counts an address toward the site's day up to its own day, whatever more it was sent", async () => {
    // Four times its day of clips without their text: one of it counts, so an address never
    // takes more of the site's day than its own.
    await spend(readsOf(50, 100), 200, "row");
    await spend(readsOf(50, 100, OTHER_ADDRESS), 50);
    await expect(spend(readsOf(50, 100, THIRD_ADDRESS), 3)).rejects.toMatchObject(SITE_SPENT);
    expect(await spent()).toBe(250);
  });

  it("counts a burned clip sent again, and never refuses it", async () => {
    await spend(readsOf(1, 1), 10, "replay");
    expect(await spent()).toBe(10);
  });

  it("spends and refuses nothing on a host that reads no address, or for no answer", async () => {
    await spend(null, 50);
    await db.query("select copypaste.spend_read_budget($1::jsonb, null, 'text')", [readsOf(0, 0)]);
    expect(await spent()).toBe(0);
  });
});

/** Each read of the clip that sends its text. */
const READS: [string, (reads: string | null) => Promise<{ r: unknown }>][] = [
  [
    "find_and_renew_clip, whole",
    async (reads) =>
      one<{ r: unknown }>(
        "select copypaste.find_and_renew_clip($1, '{}', null, null, $2::jsonb) as r",
        [await slugOf(clipId), reads],
      ),
  ],
  [
    "find_and_renew_clip, held at another version",
    async (reads) =>
      one<{ r: unknown }>(
        `select copypaste.find_and_renew_clip(slug, '{}', created_at, 2, $2::jsonb) as r
         from clips where id = $1`,
        [clipId, reads],
      ),
  ],
  [
    "find_and_renew_clip_by_link, with its text",
    async (reads) => {
      const sent = link("read");
      await addLink(clipId, sent);
      return one<{ r: unknown }>(
        "select copypaste.find_and_renew_clip_by_link($1, '{read}', true, $2::jsonb) as r",
        [sent.token_hash, reads],
      );
    },
  ],
  [
    "find_clip_catch_up",
    (reads) =>
      one<{ r: unknown }>("select copypaste.find_clip_catch_up($1, $2::jsonb) as r", [
        clipId,
        reads,
      ]),
  ],
  [
    "find_clip_entries",
    async (reads) => {
      const linkId = await giveWriteLink(clipId);
      await db.query(
        `select copypaste.send_clip_entry_as_authorized($1, false, null, $2, '123456', 9, 99)`,
        [clipId, linkId],
      );
      return one<{ r: unknown }>("select copypaste.find_clip_entries($1, $2::jsonb) as r", [
        clipId,
        reads,
      ]);
    },
  ],
  [
    "burn_on_reveal",
    async (reads) => {
      await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
      return one<{ r: unknown }>(
        "select copypaste.burn_on_reveal($1, null, now(), null, $2::jsonb) as r",
        [clipId, reads],
      );
    },
  ],
  [
    "append_clip_update_as_authorized, what others saved since",
    (reads) =>
      one<{ r: unknown }>(
        `select copypaste.append_clip_update_as_authorized($1, false, null, 1, '1', 500, 10000,
           p_reads => $2::jsonb) as r`,
        [clipId, reads],
      ),
  ],
  [
    "append_clip_update_as_authorized, behind the last whole save",
    async (reads) => {
      // Which drops the update it folds (`clips_drop_folded_updates`): the later one is left.
      await db.query("update clips set snapshot_version = 2 where id = $1", [clipId]);
      return one<{ r: unknown }>(
        `select copypaste.append_clip_update_as_authorized($1, false, null, 1, '1', 500, 10000,
           p_reads => $2::jsonb) as r`,
        [clipId, reads],
      );
    },
  ],
];

/** More than `burn_on_reveal`'s time its files go at, and an append's status around a catch-up. */
const WRAPPING_BYTES = 64;

describe("a read that sends a clip's text, or much beside it", () => {
  it.each(READS)("%s: spends what it returns, and is refused past a day", async (_case, read) => {
    await expect(read(readsOf(1))).rejects.toMatchObject(SPENT);
    await expect(read(readsOf(ROOMY, 1))).rejects.toMatchObject(SITE_SPENT);
    expect(await spent()).toBe(0);
    const { r } = await read(readsOf(ROOMY, ROOMY));
    expect(r).not.toBeNull();
    // All but the few bytes two of them wrap their answer in after.
    const unspent = (await sentBytes(r)) - (await spent());
    expect(unspent).toBeGreaterThanOrEqual(0);
    expect(unspent).toBeLessThan(WRAPPING_BYTES);
  });

  it.each(READS)("%s: spends nothing naming no budget", async (_case, read) => {
    expect((await read(null)).r).not.toBeNull();
    expect(await spent()).toBe(0);
  });
});

describe("a read that sends none of a clip's text", () => {
  /** The site's day spent, and an address's that a quarter of what it is sent stays within. */
  const NONE = readsOf(1000, 1);
  it.each<[string, (reads: string) => Promise<unknown>]>([
    [
      "of the clip as it is held",
      (reads) =>
        one(
          `select copypaste.find_and_renew_clip(slug, '{}', created_at, version, $2::jsonb) as r
           from clips where id = $1`,
          [clipId, reads],
        ),
    ],
    [
      "by a link, without its text",
      async (reads) => {
        const sent = link("read");
        await addLink(clipId, sent);
        return one(
          "select copypaste.find_and_renew_clip_by_link($1, '{}', false, $2::jsonb) as r",
          [sent.token_hash, reads],
        );
      },
    ],
    [
      "of the clip without its text",
      (reads) =>
        one(
          "select copypaste.find_clip_without_text(slug, $2::jsonb) as r from clips where id = $1",
          [clipId, reads],
        ),
    ],
    [
      "of the entries of a clip that holds none",
      (reads) => one("select copypaste.find_clip_entries($1, $2::jsonb) as r", [clipId, reads]),
    ],
    [
      "back from an append over all that was saved",
      (reads) =>
        one(
          `select copypaste.append_clip_update_as_authorized($1, false, null, 3, '1', 500, 10000,
             p_reads => $2::jsonb) as r`,
          [clipId, reads],
        ),
    ],
  ])("%s is counted, and refused past four times its address's day alone", async (_case, read) => {
    await expect(read(readsOf(1, ROOMY))).rejects.toMatchObject(SPENT);
    const { r } = (await read(NONE)) as { r: unknown };
    expect(r).not.toBeNull();
    expect(await spent()).toBe(await sentBytes(r));
  });

  it("finds an expired clip past the day, for the API to delete it", async () => {
    await db.query("update clips set expires_at = now() - interval '1 minute' where id = $1", [
      clipId,
    ]);
    const slug = await slugOf(clipId);
    const whole = "select copypaste.find_and_renew_clip($1, '{}', null, null, $2::jsonb) as r";
    const without = "select copypaste.find_clip_without_text($1, $2::jsonb) as r";
    for (const read of [whole, without]) {
      expect((await one<{ r: unknown }>(read, [slug, readsOf(0, 0)])).r).not.toBeNull();
    }
    expect(await spent()).toBe(0);
  });

  it("finds a free name free past the day", async () => {
    expect(
      await one("select copypaste.find_and_renew_clip('free', '{}', null, null, $1::jsonb) as r", [
        NONE,
      ]),
    ).toEqual({ r: null });
  });
});

describe("a refused read", () => {
  it("renews no clip kept while in use", async () => {
    const kept = await createClip(null);
    await db.query("update clips set expires_at = now() + interval '1 hour' where id = $1", [kept]);
    const expiry = () => one("select expires_at from clips where id = $1", [kept]);
    const before = await expiry();
    const read = (bytes: number) =>
      db.query(
        `select copypaste.find_and_renew_clip(slug, '{}', null, null, $2::jsonb)
         from clips where id = $1`,
        [kept, readsOf(bytes)],
      );
    await expect(read(1)).rejects.toMatchObject(SPENT);
    expect(await expiry()).toEqual(before);
    await read(ROOMY);
    expect(await expiry()).not.toEqual(before);
  });

  it("burns no clip, and an append refused stores nothing", async () => {
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    await expect(
      db.query("select copypaste.burn_on_reveal($1, null, now(), $2, $3::jsonb)", [
        clipId,
        REQUEST_KEY,
        readsOf(1),
      ]),
    ).rejects.toMatchObject(SPENT);
    await expect(
      db.query(
        `select copypaste.append_clip_update_as_authorized($1, true, null, 1, '1', 500, 10000,
           p_reads => $2::jsonb)`,
        [clipId, readsOf(1)],
      ),
    ).rejects.toMatchObject(SPENT);
    expect(await one("select version from clips where id = $1", [clipId])).toEqual({ version: 3 });
  });
});

describe("find_and_count_applied_request", () => {
  const applied = (reads: string) =>
    one<{ r: { answer: { content: string } } | null }>(
      "select copypaste.find_and_count_applied_request($1, $2::jsonb) as r",
      [REQUEST_KEY, reads],
    ).then(({ r }) => r);

  it("sends a burned clip again three times past the day, spent each time, and no fourth", async () => {
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    await db.query("select copypaste.burn_on_reveal($1, null, now() + interval '1 hour', $2)", [
      clipId,
      REQUEST_KEY,
    ]);
    const { bytes } = await one<{ bytes: number }>(
      "select octet_length(answer::text) as bytes from clip_requests",
    );
    for (const time of [1, 2, 3]) {
      expect((await applied(readsOf(1, 1)))?.answer.content).toBe("12345");
      expect(await spent()).toBe(time * bytes);
    }
    await expect(applied(readsOf(1, 1))).rejects.toMatchObject(SPENT);
    // Within its day, it is sent as any read.
    expect((await applied(readsOf(ROOMY)))?.answer.content).toBe("12345");
  });

  it("spends nothing for a record that holds no text", async () => {
    await db.query(
      "select copypaste.update_clip_at_version($1, 3, '{\"burn_version\": 1}'::jsonb, $2, 'save')",
      [clipId, REQUEST_KEY],
    );
    expect(await applied(readsOf(0, 0))).toMatchObject({ kind: "save" });
    expect(await spent()).toBe(0);
  });
});
