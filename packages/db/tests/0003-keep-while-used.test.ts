import { keptWhileUsedRenewBelowMinutes, SITE_LIMIT_BOUNDS } from "@copypaste/core/limits";
import {
  GET_CASE_REQUESTERS,
  GET_CASES,
  KEPT_WHILE_USED_CASES,
  TEST_SITE_LIMITS,
} from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { addLink, findByLink, link, removeLink, SEALED_SECRET } from "./link-db.ts";
import {
  addFile,
  confirmUpload,
  createClip,
  db,
  createClipInSlots,
  one,
  PROOF_HASH,
  setupMigratedDb,
} from "./test-db.ts";

setupMigratedDb();

/** A clip's expiry, as how far past the test's `now()` it lies, and whether it is kept so. */
const lifeOf = (clipId: string) =>
  one<{ left: string; kept: boolean; version: number }>(
    `select (expires_at - now())::text as left, kept_while_used as kept, version
     from clips where id = $1`,
    [clipId],
  );

const KEPT_DAYS = TEST_SITE_LIMITS.keptWhileUsedDays;
const WINDOW = `${KEPT_DAYS} days`;
/** The test site's renewal threshold: 2 days of its 3-day window. */
const RENEW_BELOW_DAYS = keptWhileUsedRenewBelowMinutes(KEPT_DAYS) / (24 * 60);

/** A clip kept while in use, its expiry moved to `left` from now without a write. */
async function keptClip(left = "1 day") {
  const clipId = await createClip(null);
  await db.query(`update clips set expires_at = now() + $2::interval where id = $1`, [
    clipId,
    left,
  ]);
  return clipId;
}

/** The hash of a proof of a key no clip here is under. */
const OTHER = "f".repeat(64);

/** Opens the clip, sending the key proofs `proofHashes` hash (empty: none), as a device does. */
const load = (
  slug: string,
  held?: { createdAt: string; version: number },
  proofHashes: readonly string[] = [],
) =>
  db.query(
    held
      ? "select copypaste.find_and_renew_clip($1, $2, $3, $4)"
      : "select copypaste.find_and_renew_clip($1, $2)",
    held ? [slug, proofHashes, held.createdAt, held.version] : [slug, proofHashes],
  );

const slugOf = (clipId: string) =>
  one<{ slug: string; created_at: string; version: number }>(
    "select slug, created_at::text, version from clips where id = $1",
    [clipId],
  );

it.each([1, 2, 3, 7, 30, 365])(
  "renews a clip kept %i days on an open as often as the page says",
  async (days) => {
    const { renew } = await one<{ renew: boolean }>(
      `select copypaste.kept_while_used_renew_below($1)
         = make_interval(mins => $2) as renew`,
      [days, keptWhileUsedRenewBelowMinutes(days)],
    );
    expect(renew).toBe(true);
  },
);

describe("a clip asked to keep", () => {
  it("is kept while in use for the days it is given when made without an expiry", async () => {
    const clipId = await createClip(null);
    expect(await lifeOf(clipId)).toMatchObject({ left: WINDOW, kept: true });
    const thirty = await createClip(null, 30);
    expect(await lifeOf(thirty)).toMatchObject({ left: "30 days", kept: true });
  });

  it("is refused without the days to keep it", async () => {
    await expect(
      db.query("insert into clips (slug, owner_token_hash, expires_at) values ('k', 'h', null)"),
    ).rejects.toThrow(/needs its kept_days/);
  });

  it("is refused with days out of the site's bounds", async () => {
    const { min, max } = SITE_LIMIT_BOUNDS.keptWhileUsedDays;
    await createClip(null, min);
    await createClip(null, max);
    await expect(createClip(null, min - 1)).rejects.toThrow(/clips_kept_days_check/);
    await expect(createClip(null, max + 1)).rejects.toThrow(/clips_kept_days_check/);
  });

  it("keeps the expiry it was made with otherwise", async () => {
    const clipId = await createClip("now() + interval '15 minutes'");
    expect(await lifeOf(clipId)).toMatchObject({ left: "00:15:00", kept: false });
  });
});

describe("a write", () => {
  // A clip kept while in use starts a day from its end (due its renewal) or at the renewal's
  // threshold (not yet due), a fixed one an hour: each tells apart an expiry kept from one
  // renewed or set.
  const BEFORE = {
    "kept, due": "1 day",
    "kept, fresh": `${RENEW_BELOW_DAYS} days`,
    fixed: "01:00:00",
  };
  const SET = "02:00:00";

  it.each(KEPT_WHILE_USED_CASES)("$when", async ({ before: was, sets, after }) => {
    const clipId =
      was === "fixed" ? await createClip("now() + interval '1 hour'") : await keptClip(BEFORE[was]);
    await db.query(
      `select copypaste.update_clip_at_version($1, 1, jsonb_build_object('content', 'words') ||
         case $2
           when 'none' then jsonb_build_object('expires_at', null, 'kept_days', $4::int)
           when 'another' then jsonb_build_object('expires_at', now() + $3::interval)
           else '{}'::jsonb
         end, null)`,
      [clipId, sets, SET, KEPT_DAYS],
    );
    const left = { window: WINDOW, "as before": BEFORE[was], "as set": SET }[after.expires];
    expect(await lifeOf(clipId)).toEqual({ left, kept: after.kept, version: 2 });
    const { days } = await one<{ days: number | null }>(
      "select kept_days as days from clips where id = $1",
      [clipId],
    );
    expect(days).toBe(after.kept ? KEPT_DAYS : null);
  });

  it("renews a clip kept while in use with just under the renewal's threshold left", async () => {
    const clipId = await keptClip(`${RENEW_BELOW_DAYS} days - 1 second`);
    await db.query(
      `select copypaste.update_clip_at_version($1, 1, '{"content": "words"}'::jsonb, null)`,
      [clipId],
    );
    expect(await lifeOf(clipId)).toEqual({ left: WINDOW, kept: true, version: 2 });
  });

  it("keeps a clip kept already by its own days, whatever the site's are now", async () => {
    const clipId = await createClip(null, 30);
    await db.query("update clips set expires_at = now() + interval '1 day' where id = $1", [
      clipId,
    ]);
    await db.query(
      `select copypaste.update_clip_at_version($1, 1, '{"content": "words"}'::jsonb, null)`,
      [clipId],
    );
    expect(await lifeOf(clipId)).toEqual({ left: "30 days", kept: true, version: 2 });
  });

  it("renews a clip kept while in use, due its renewal, whatever the write, confirming a file", async () => {
    const clipId = await keptClip();
    const file = await addFile(clipId, { uploaded: false });
    expect((await confirmUpload(clipId, file.id)).status).toBe("ok");
    expect(await lifeOf(clipId)).toEqual({ left: WINDOW, kept: true, version: 2 });
  });
});

describe("an open (find_and_renew_clip)", () => {
  it.each([
    { when: "it has a day left", left: "1 day", after: WINDOW },
    {
      when: "it has just under the renewal's threshold left",
      left: `${RENEW_BELOW_DAYS} days - 1 second`,
      after: WINDOW,
    },
    {
      when: "it has the renewal's threshold left",
      left: `${RENEW_BELOW_DAYS} days`,
      after: `${RENEW_BELOW_DAYS} days`,
    },
    { when: "it has expired", left: "-1 second", after: "-00:00:01" },
  ])("renews a clip kept while in use when $when, to $after", async ({ left, after }) => {
    const clipId = await keptClip(left);
    await load((await slugOf(clipId)).slug);
    expect(await lifeOf(clipId)).toEqual({ left: after, kept: true, version: 1 });
  });

  it("renews a clip by its own days, past a day under them", async () => {
    const clipId = await createClip(null, 30);
    await db.query("update clips set expires_at = now() + interval '29 days' where id = $1", [
      clipId,
    ]);
    await load((await slugOf(clipId)).slug);
    expect(await lifeOf(clipId)).toEqual({ left: "29 days", kept: true, version: 1 });
    await db.query("update clips set expires_at = now() + interval '28 days' where id = $1", [
      clipId,
    ]);
    await load((await slugOf(clipId)).slug);
    expect(await lifeOf(clipId)).toEqual({ left: "30 days", kept: true, version: 1 });
  });

  it("renews one a device holds as it is, answered without its text", async () => {
    const clipId = await keptClip();
    const { slug, created_at, version } = await slugOf(clipId);
    await load(slug, { createdAt: created_at, version });
    expect(await lifeOf(clipId)).toEqual({ left: WINDOW, kept: true, version: 1 });
  });

  // The database knows no owner: what it renews for a load reads the clip and the proof alone.
  it.each(GET_CASES)(
    "renews a clip $clip, kept while in use, loaded by $requester: $renews",
    async (c) => {
      const clipId = c.clip.startsWith("encrypted") ? await createClipInSlots() : await keptClip();
      await db.query(
        `update clips set kept_while_used = true, kept_days = $2, burn_after_read = $3,
           expires_at = now() + interval '1 day' where id = $1`,
        [clipId, KEPT_DAYS, c.clip.endsWith("burning")],
      );
      const sent = { "the key's": [PROOF_HASH], "another key's": [OTHER], none: [] };
      await load(
        (await slugOf(clipId)).slug,
        undefined,
        sent[GET_CASE_REQUESTERS[c.requester].proof],
      );
      const left = c.renews ? WINDOW : "1 day";
      expect(await lifeOf(clipId)).toEqual({ left, kept: true, version: 1 });
    },
  );

  it.each([
    { sent: "the key's proof", proofHashes: [PROOF_HASH], after: WINDOW },
    { sent: "another key's proof beside its own", proofHashes: [OTHER, PROOF_HASH], after: WINDOW },
    { sent: "no proof", proofHashes: [], after: "1 day" },
    { sent: "another key's proof", proofHashes: [OTHER], after: "1 day" },
  ])("renews an encrypted clip for a load sending $sent, to $after", async (c) => {
    const clipId = await createClipInSlots();
    await db.query(
      `update clips set kept_while_used = true, kept_days = $2,
         expires_at = now() + interval '1 day' where id = $1`,
      [clipId, KEPT_DAYS],
    );
    const { slug, created_at, version } = await slugOf(clipId);
    await load(slug, undefined, c.proofHashes);
    expect(await lifeOf(clipId)).toEqual({ left: c.after, kept: true, version: 1 });
    // Held by the device as it is, the same.
    await db.query("update clips set expires_at = now() + interval '1 day' where id = $1", [
      clipId,
    ]);
    await load(slug, { createdAt: created_at, version }, c.proofHashes);
    expect(await lifeOf(clipId)).toEqual({ left: c.after, kept: true, version: 1 });
  });

  // A link's holder proves no key: its request renews the clip when the server says its link's
  // kind is one whose requests use the clip (`LINK_RENEWS`), never by the clip's name.
  it.each([
    { held: "a link of a kind named", link: "read", renewing: ["read"], off: false, after: WINDOW },
    {
      held: "a link of a kind not named",
      link: "write",
      renewing: ["read"],
      off: false,
      after: "1 day",
    },
    { held: "a link turned off", link: "read", renewing: ["read"], off: true, after: "1 day" },
  ] as const)("renews an encrypted clip for a request holding $held, to $after", async (c) => {
    const clipId = await createClipInSlots();
    const sent = link(c.link, SEALED_SECRET);
    const { link_id } = await addLink(clipId, sent, { keyId: "key-1" });
    if (c.off) await removeLink(clipId, String(link_id), false, "key-1");
    // After the link writes, which renew it as any write renews a clip due its renewal.
    await db.query(
      `update clips set kept_while_used = true, kept_days = $2,
         expires_at = now() + interval '1 day' where id = $1`,
      [clipId, KEPT_DAYS],
    );
    const { version } = await slugOf(clipId);
    await findByLink(sent.token_hash, { renewing: [...c.renewing] });
    expect(await lifeOf(clipId)).toEqual({ left: c.after, kept: true, version });
  });

  it("leaves a fixed expiry as it is", async () => {
    const clipId = await createClip("now() + interval '1 day'");
    await load((await slugOf(clipId)).slug);
    expect(await lifeOf(clipId)).toEqual({ left: "1 day", kept: false, version: 1 });
  });

  it("answers whether the clip is kept so, held by the device or whole", async () => {
    const clipId = await keptClip();
    const { slug, created_at, version } = await slugOf(clipId);
    const kept = (sql: string, params: unknown[]) =>
      one<{ kept: boolean }>(
        `select (${sql} -> 'clip' ->> 'kept_while_used')::boolean as kept`,
        params,
      );
    expect(await kept("copypaste.find_and_renew_clip($1, '{}')", [slug])).toEqual({ kept: true });
    expect(
      await kept("copypaste.find_and_renew_clip($1, '{}', $2, $3)", [slug, created_at, version]),
    ).toEqual({
      kept: true,
    });
  });
});

it("is deleted by the cleanup once unused past its window", async () => {
  const clipId = await keptClip("-1 second");
  expect(await one("select copypaste.reclaim_expired() as n")).toEqual({ n: 1 });
  expect(await db.query("select 1 from clips where id = $1", [clipId])).toMatchObject({
    rows: [],
  });
});
