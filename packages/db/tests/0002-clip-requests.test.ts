import { IDEMPOTENCY_KEY_TTL_HOURS } from "@copypaste/core/limits";
import { describe, expect, it } from "vitest";
import { keptRequest, REQUEST_KEY } from "./request-db.ts";
import {
  createClip,
  createClipAs,
  db,
  one,
  registerFile,
  setupMigratedDb,
  updateClipAt,
} from "./test-db.ts";
import { APPLIED_REQUEST_KINDS } from "../src/clip-requests.ts";

setupMigratedDb();

describe("a request kept by its Idempotency-Key", () => {
  it("is of a kind the API knows (APPLIED_REQUEST_KINDS), and of no other", async () => {
    const clipId = await createClip();
    const keep = (kind: string, version: number | null = 1) =>
      db.query("select copypaste.record_clip_request($1, $2, $3, $4)", [
        REQUEST_KEY,
        clipId,
        kind,
        version,
      ]);
    for (const [kind, { versioned }] of Object.entries(APPLIED_REQUEST_KINDS)) {
      await keep(kind, versioned ? 1 : null);
      expect(await keptRequest()).toMatchObject({ kind, version: versioned ? 1 : null });
      // With a version only for a kind that records one (`versioned`), and never without.
      await expect(keep(kind, versioned ? null : 1)).rejects.toMatchObject({
        constraint: "clip_requests_version_by_kind",
      });
    }
    await expect(keep("another")).rejects.toMatchObject({ constraint: "clip_requests_kind_check" });
    const listed = await one<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conname = 'clip_requests_kind_check'`,
    );
    const inDatabase = [...listed.def.matchAll(/'(\w+)'::text/g)].map(([, kind]) => kind);
    expect(inDatabase.sort()).toEqual(Object.keys(APPLIED_REQUEST_KINDS).sort());
  });

  it("is kept with the clip a create made, at its version", async () => {
    const made = await createClipAs("made", REQUEST_KEY);
    expect(await keptRequest()).toEqual({
      clip_id: made?.id,
      kind: "create",
      version: 1,
      answer: null,
      hours: IDEMPOTENCY_KEY_TTL_HOURS,
    });
  });

  it("isn't kept by a create refused for a name already taken", async () => {
    await createClipAs("made", null);
    expect(await createClipAs("made", REQUEST_KEY)).toBeNull();
    expect(await keptRequest()).toBeUndefined();
  });

  it("is kept with the version an update moved the clip to", async () => {
    const clipId = await createClip();
    await updateClipAt(clipId, 1, { burn_after_read: true }, REQUEST_KEY);
    expect(await keptRequest()).toMatchObject({ clip_id: clipId, kind: "save", version: 2 });
  });

  it("is kept as the write an update says it is", async () => {
    const clipId = await createClip();
    await updateClipAt(clipId, 1, { expiry_version: 1 }, REQUEST_KEY, "change_expiry");
    expect(await keptRequest()).toMatchObject({ kind: "change_expiry", version: 2 });
  });

  it.each(["update", "delete", null])(
    "isn't kept by an update as %s, no write of its own, which is refused",
    async (kind) => {
      const clipId = await createClip();
      await expect(
        updateClipAt(clipId, 1, { burn_after_read: true }, REQUEST_KEY, kind),
      ).rejects.toMatchObject({ code: "22023" });
      expect(await keptRequest()).toBeUndefined();
    },
  );

  it("isn't kept by an update refused for a version moved past", async () => {
    const clipId = await createClip();
    expect(await updateClipAt(clipId, 0, { burn_after_read: true }, REQUEST_KEY)).toBeNull();
    expect(await keptRequest()).toBeUndefined();
  });

  it("names the clip its key last made, once the clip it made before is gone", async () => {
    // A create whose response was lost, retried after its clip expired, makes the clip again.
    const first = await createClipAs("made", REQUEST_KEY);
    await db.query("delete from clips where id = $1", [first?.id]);
    const again = await createClipAs("made", REQUEST_KEY);
    expect(await keptRequest()).toEqual({
      clip_id: again?.id,
      kind: "create",
      version: 1,
      answer: null,
      hours: IDEMPOTENCY_KEY_TTL_HOURS,
    });
  });

  it("is kept by a deletion, with no version", async () => {
    const clipId = await createClip();
    await db.query("select copypaste.delete_clip_as_authorized($1, false, null, now(), $2)", [
      clipId,
      REQUEST_KEY,
    ]);
    expect(await keptRequest()).toMatchObject({
      clip_id: clipId,
      kind: "delete",
      version: null,
      answer: null,
    });
  });

  it("is kept by a burn with the clip as it burned, until its files go", async () => {
    const clipId = await createClip();
    await db.query("update clips set content = 'secret', burn_after_read = true where id = $1", [
      clipId,
    ]);
    await db.query("select copypaste.burn_on_reveal($1, null, now() + interval '2 hours', $2)", [
      clipId,
      REQUEST_KEY,
    ]);
    const row = await keptRequest();
    expect(row).toMatchObject({ clip_id: clipId, kind: "reveal", version: null, hours: 2 });
    expect(row?.answer).toMatchObject({ id: clipId, content: "secret" });
  });

  it("isn't kept by a reveal that burned nothing", async () => {
    const clipId = await createClip();
    await db.query("select copypaste.burn_on_reveal($1, null, now(), $2)", [clipId, REQUEST_KEY]);
    expect(await keptRequest()).toBeUndefined();
  });

  it("is kept by a registered upload with its file's id, and not by a refused one", async () => {
    const clipId = await createClip();
    const register = (key: string, maxFiles: number) => registerFile(clipId, { key, maxFiles });
    expect(await register(REQUEST_KEY, 10)).toBe("ok");
    const fileId = await one<{ id: string }>("select id from clip_files where clip_id = $1", [
      clipId,
    ]);
    expect(await keptRequest()).toMatchObject({
      kind: "register_file",
      version: null,
      answer: { file_id: fileId.id },
    });
    // A copy of it waited for the lock: it registers nothing more.
    expect(await register(REQUEST_KEY, 10)).toBe("replayed");
    const files = await one<{ n: number }>(
      "select count(*)::int as n from clip_files where clip_id = $1",
      [clipId],
    );
    expect(files.n).toBe(1);
    const refusedKey = "77777777-7777-4777-8777-777777777777";
    expect(await register(refusedKey, 1)).toBe("full");
    expect(await keptRequest(refusedKey)).toBeUndefined();
  });

  it("is dropped by the cleanup once its time is past", async () => {
    const clipId = await createClip();
    await db.query(
      "insert into clip_requests values ($1, $2, 'save', 1, null, now() - interval '1 second')",
      [REQUEST_KEY, clipId],
    );
    await db.query("select copypaste.reclaim_expired()");
    expect(await keptRequest()).toBeUndefined();
  });
});

describe("find_and_count_applied_request", () => {
  const found = (key = REQUEST_KEY) =>
    one<{ found: unknown }>("select copypaste.find_and_count_applied_request($1) as found", [
      key,
    ]).then((row) => row.found);

  it("reads the request its key named: the clip, the version and the answer", async () => {
    const clipId = await createClip();
    await updateClipAt(clipId, 1, { burn_after_read: true }, REQUEST_KEY);
    await db.query("update clip_requests set answer = $1 where idempotency_key = $2", [
      { file_id: "f" },
      REQUEST_KEY,
    ]);
    expect(await found()).toEqual({
      clip_id: clipId,
      kind: "save",
      version: 2,
      answer: { file_id: "f" },
    });
  });

  it("reads a deletion's record, which names no version", async () => {
    const clipId = await createClip();
    await db.query("select copypaste.delete_clip_as_authorized($1, false, null, now(), $2)", [
      clipId,
      REQUEST_KEY,
    ]);
    expect(await found()).toEqual({
      clip_id: clipId,
      kind: "delete",
      version: null,
      answer: null,
    });
  });

  it("finds none for a key no request named, beside another key's record", async () => {
    const clipId = await createClip();
    await updateClipAt(clipId, 1, { burn_after_read: true }, REQUEST_KEY);
    expect(await found("77777777-7777-4777-8777-777777777777")).toBeNull();
  });

  it.each([
    ["no request named the key", null],
    ["its record expires now", "now()"],
    ["its record expired", "now() - interval '1 second'"],
  ])("finds none when %s", async (_case, expiresAt) => {
    const clipId = await createClip();
    if (expiresAt) {
      await updateClipAt(clipId, 1, { burn_after_read: true }, REQUEST_KEY);
      await db.query(
        `update clip_requests set expires_at = ${expiresAt} where idempotency_key = $1`,
        [REQUEST_KEY],
      );
    }
    expect(await found()).toBeNull();
  });
});
