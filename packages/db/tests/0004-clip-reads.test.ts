import { describe, expect, it } from "vitest";
import { db, one, createClip, addFile, setupMigratedDb } from "./test-db.ts";

setupMigratedDb();

type Found = {
  held: boolean;
  clip: Record<string, unknown> & {
    clip_files?: { id: string }[];
    clip_updates?: { seq: number; crdt_update: string }[];
  };
} | null;

const find = (slug: string, createdAt: string | null = null, version: number | null = null) =>
  one<{ found: Found }>("select copypaste.find_and_renew_clip($1, $2, $3) as found", [
    slug,
    createdAt,
    version,
  ]).then((r) => r.found);

async function clipRow(clipId: string) {
  return one<{ slug: string; created_at: string; version: number }>(
    "select slug, to_jsonb(created_at) #>> '{}' as created_at, version from clips where id = $1",
    [clipId],
  );
}

describe("find_and_renew_clip", () => {
  it("loads the clip whole, its files and its updates oldest first, when none is held", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    await db.query(
      "insert into clip_updates (clip_id, seq, crdt_update) values ($1, 3, 'b'), ($1, 2, 'a')",
      [clipId],
    );
    const { slug } = await clipRow(clipId);

    const found = await find(slug);
    expect(found?.held).toBe(false);
    expect(found?.clip).toMatchObject({ id: clipId, content: "" });
    expect(found?.clip.clip_files?.map((f) => f.id)).toEqual([file.id]);
    expect(found?.clip.clip_updates).toEqual([
      { seq: 2, crdt_update: "a" },
      { seq: 3, crdt_update: "b" },
    ]);
  });

  it("answers with the row alone, no text, for the clip and version the caller holds", async () => {
    const clipId = await createClip();
    const { slug, created_at, version } = await clipRow(clipId);

    const found = await find(slug, created_at, version);
    expect(found?.held).toBe(true);
    expect(found?.clip).toMatchObject({ id: clipId, version, expires_at: expect.any(String) });
    expect(found?.clip).not.toHaveProperty("content");
    expect(found?.clip).not.toHaveProperty("crdt_state");
    expect(found?.clip).not.toHaveProperty("clip_updates");
  });

  it("loads the clip whole once it moved past the version held, or is another clip", async () => {
    const clipId = await createClip();
    const { slug, created_at, version } = await clipRow(clipId);
    expect((await find(slug, created_at, version - 1))?.held).toBe(false);
    expect((await find(slug, "2020-01-01T00:00:00+00:00", version))?.held).toBe(false);
  });

  it("finds nothing under a free name", async () => {
    expect(await find("no-such-clip")).toBeNull();
  });

  /**
   * Deletes every clip between find_and_renew_clip's renewal and its read, as a burn or a deletion
   * another request commits then would: the renewal's check runs it.
   */
  async function deleteOnceRenewalIsChecked() {
    await db.exec(`
      create or replace function copypaste.kept_while_used_renew_below(p_kept_days int)
      returns interval language plpgsql volatile set search_path = '' as $fn$
      begin
        delete from copypaste.clips;
        return make_interval(days => p_kept_days);
      end;
      $fn$`);
  }

  it.each([
    { held: "none", version: (_v: number) => null },
    { held: "its version", version: (v: number) => v },
  ])("answers a clip deleted while it loads, $held held, as a free name", async ({ version }) => {
    const clipId = await createClip(null);
    const row = await clipRow(clipId);
    await deleteOnceRenewalIsChecked();

    const held = version(row.version);
    expect(await find(row.slug, held === null ? null : row.created_at, held)).toBeNull();
  });
});

// A volatile function takes a snapshot of its own: find_and_renew_clip's answer would read two
// again.
it.each(["clip_without_text", "clip_files_of", "clip_updates_of"])(
  "%s reads on its caller's snapshot, as find_and_renew_clip's one statement needs",
  async (name) => {
    const { volatility } = await one<{ volatility: string }>(
      `select provolatile as volatility from pg_proc
       where proname = $1 and pronamespace = 'copypaste'::regnamespace`,
      [name],
    );
    expect(volatility).toBe("s");
  },
);

describe("find_clip_without_text", () => {
  type WithoutText = Record<string, unknown> & { clip_files: { id: string }[] };
  const find = (slug: string) =>
    one<{ found: WithoutText | null }>("select copypaste.find_clip_without_text($1) as found", [
      slug,
    ]).then((r) => r.found);

  it("loads the clip's settings, its files and its last save, never its text", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId, { uploaded: false });
    const saveId = crypto.randomUUID();
    await db.query(
      `update clips set content = 'words', crdt_state = 'state', crdt_snapshot = 'snap',
         last_save_id = $2, burn_after_read = true where id = $1`,
      [clipId, saveId],
    );
    await db.query("insert into clip_updates (clip_id, seq, crdt_update) values ($1, 2, 'u')", [
      clipId,
    ]);
    const { slug, created_at, version } = await clipRow(clipId);

    const found = await find(slug);
    expect(found).toMatchObject({
      id: clipId,
      slug,
      created_at,
      version,
      burn_after_read: true,
      owner_token_hash: "hash",
      last_save_id: saveId,
      has_crdt_state: true,
    });
    expect(found?.clip_files.map((f) => f.id)).toEqual([file.id]);
    for (const text of ["content", "crdt_state", "crdt_snapshot", "clip_updates"]) {
      expect(found).not.toHaveProperty(text);
    }
  });

  it("answers every column of the clip but its text and its last save", async () => {
    const { slug } = await clipRow(await createClip());
    const { rows } = await db.query<{ name: string }>(
      `select column_name as name from information_schema.columns
       where table_schema = 'copypaste' and table_name = 'clips'`,
    );
    const text = ["content", "crdt_state", "crdt_snapshot", "last_save_id"];
    const row = rows.map((r) => r.name).filter((name) => !text.includes(name));
    const found = await find(slug);
    const extra = ["last_save_id", "has_crdt_state", "clip_files"];
    expect(Object.keys(found ?? {}).sort()).toEqual([...row, ...extra].sort());
  });

  it("says when no CRDT state is stored", async () => {
    const { slug } = await clipRow(await createClip());
    expect(await find(slug)).toMatchObject({ has_crdt_state: false, last_save_id: null });
  });

  it("finds nothing under a free name", async () => {
    expect(await find("no-such-clip")).toBeNull();
  });
});

describe("find_clip_catch_up", () => {
  const catchUp = (clipId: string) =>
    one<{ found: Record<string, unknown> | null }>(
      "select copypaste.find_clip_catch_up($1) as found",
      [clipId],
    ).then((r) => r.found);

  it("loads the stored state's snapshot and the updates on top, oldest first, not the text", async () => {
    const clipId = await createClip();
    await db.query(
      "update clips set content = 'words', crdt_state = 'state', crdt_snapshot = 'snap' where id = $1",
      [clipId],
    );
    await db.query(
      "insert into clip_updates (clip_id, seq, crdt_update) values ($1, 3, 'b'), ($1, 2, 'a')",
      [clipId],
    );
    const { created_at, version } = await clipRow(clipId);
    const found = await catchUp(clipId);
    expect(found).toMatchObject({
      id: clipId,
      created_at,
      version,
      crdt_snapshot: "snap",
      clip_updates: [
        { seq: 2, crdt_update: "a" },
        { seq: 3, crdt_update: "b" },
      ],
    });
    expect(found).not.toHaveProperty("content");
    expect(found).not.toHaveProperty("crdt_state");
  });

  it("finds nothing once the clip is gone", async () => {
    expect(await catchUp(crypto.randomUUID())).toBeNull();
  });
});
