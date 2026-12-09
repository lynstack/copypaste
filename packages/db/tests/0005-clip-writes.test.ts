import { uploadPathOf } from "@copypaste/core/files";
import {
  MAX_LINK_SLOTS,
  MAX_LOG_UPDATES,
  MAX_STORED_CRDT_STATE_BYTES,
} from "@copypaste/core/limits";
import { isRefusalCode } from "@copypaste/core/refusals";
import {
  CHANGE_CASE,
  CHANGE_CASES,
  APPEND_CASES,
  APPEND_LIMITS,
  type AppendCaseClip,
  BESIDE_SAVE_CASES,
  loggedUpdate,
  keyIdOf,
  SAVE_CASE,
  seqOf,
  updateOf,
} from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { addLink, link } from "./link-db.ts";
import { keptRequest, REQUEST_KEY } from "./request-db.ts";
import {
  addFile,
  createClip,
  createClipAs,
  db,
  freezeDbClock,
  one,
  setupMigratedDb,
  subjectOf,
  updateClipAt,
  maybeOne,
  dueAt,
  queued,
  UPLOAD_OBJECT_DUE,
  confirmUpload,
  createClipInSlots,
  keySlot,
  keySlotsOf,
  ENTRY_KEY,
  IN_SLOTS,
  keyedWhen,
  PROOF_HASH,
} from "./test-db.ts";
import { CLIP_CHANGE_COLUMNS } from "../src/clip-writes.ts";

setupMigratedDb();

const rowOf = (clipId: string) =>
  one<Record<string, unknown>>("select * from clips where id = $1", [clipId]);

describe("create_clip", () => {
  it("makes the clip with what it was sent, and answers its row", async () => {
    const saveId = crypto.randomUUID();
    const { made } = await one<{ made: Record<string, unknown> | null }>(
      `select copypaste.create_clip('made', 'words', 'state', 'snap', $1, false, null, null, null,
         true, 'hash', '2099-01-01T00:00:00Z', null) as made`,
      [saveId],
    );
    const expected = {
      slug: "made",
      content: "words",
      crdt_state: "state",
      crdt_snapshot: "snap",
      last_save_id: saveId,
      encrypted: false,
      key_id: null,
      write_proof_hash: null,
      burn_after_read: true,
      owner_token_hash: "hash",
      version: 1,
    };
    expect(made).toMatchObject(expected);
    expect(await rowOf(String(made?.id))).toMatchObject(expected);
  });

  it("answers null and makes nothing when the name holds a clip already", async () => {
    const first = await createClipAs("made", null);
    expect(await createClipAs("made", null)).toBeNull();
    const { n } = await one<{ n: number }>("select count(*)::int as n from clips");
    expect(n).toBe(1);
    expect(first).toMatchObject({ version: 1 });
  });
});

describe("create_clip of an encrypted clip", () => {
  /** create_clip's result for an encrypted clip, `proof` its write proof's hash. */
  const create = (slots: unknown, proof: string | null = PROOF_HASH) =>
    one<{ made: Record<string, unknown> | null }>(
      `select copypaste.create_clip('slots', '', null, null, null, true, 'key-1', $1, $2::jsonb,
         false, 'hash', now() + interval '15 minutes', $3, p_entry_key => $4::jsonb) as made`,
      [
        proof,
        slots === null ? null : JSON.stringify(slots),
        REQUEST_KEY,
        JSON.stringify(ENTRY_KEY),
      ],
    ).then((r) => r.made);
  const clips = () => one<{ n: number }>("select count(*)::int as n from clips").then((r) => r.n);

  it("makes the clip with its write proof's hash and its slots, under its key", async () => {
    const slots = [keySlot("passphrase"), keySlot("link")];
    const made = await create(slots);
    expect(made).toMatchObject({
      encrypted: true,
      key_id: "key-1",
      write_proof_hash: PROOF_HASH,
    });
    const stored = await keySlotsOf(String(made?.id));
    expect(stored.map(({ slot_id }) => slot_id).sort()).toEqual(slots.map((s) => s.slot_id).sort());
    for (const slot of stored) {
      expect(slot).toEqual({
        ...slots.find((s) => s.slot_id === slot.slot_id),
        key_id: "key-1",
        created_at: expect.any(String),
        seq: expect.any(Number),
      });
    }
    expect(await keptRequest()).toMatchObject({ clip_id: made?.id, version: 1 });
  });

  it(`takes a passphrase slot and ${MAX_LINK_SLOTS} link slots`, async () => {
    const links = Array.from({ length: MAX_LINK_SLOTS }, () => keySlot("link"));
    const made = await create([keySlot("passphrase"), ...links]);
    expect(await keySlotsOf(String(made?.id))).toHaveLength(MAX_LINK_SLOTS + 1);
  });

  it.each([
    ["no slots", null],
    ["an empty set of slots", []],
    ["slots that aren't a list", { slot: keySlot("link") }],
    ["two passphrase slots", [keySlot("passphrase"), keySlot("passphrase")]],
    [
      `${MAX_LINK_SLOTS + 1} link slots`,
      Array.from({ length: MAX_LINK_SLOTS + 1 }, () => keySlot("link")),
    ],
  ])("refuses %s, making nothing", async (_case, slots) => {
    await expect(create(slots)).rejects.toMatchObject({ code: "22023" });
    expect(await clips()).toBe(0);
    expect(await keptRequest()).toBeUndefined();
  });

  it("refuses slots for a clip with no write proof, making nothing", async () => {
    await expect(create([keySlot("link")], null)).rejects.toMatchObject({ code: "22023" });
    expect(await clips()).toBe(0);
  });
});

describe("update_clip_at_version", () => {
  it("may change the columns the API names, and only those", async () => {
    const { columns } = await one<{ columns: string[] }>(
      "select copypaste.clip_change_columns() as columns",
    );
    expect(columns).toEqual([...CLIP_CHANGE_COLUMNS]);
  });

  it("changes only what it is sent, over the version it names, moving the version on", async () => {
    const clipId = await createClip();
    await db.query("update clips set content = 'kept', crdt_state = 's' where id = $1", [clipId]);
    const before = await rowOf(clipId);
    const changed = await updateClipAt(clipId, 1, { burn_after_read: true, burn_version: 1 });
    expect(changed).toMatchObject({ id: clipId, version: 2, burn_after_read: true });
    expect(changed).not.toHaveProperty("content");
    expect(await rowOf(clipId)).toMatchObject({
      ...before,
      burn_after_read: true,
      burn_version: 1,
      version: 2,
      updated_at: expect.any(Date),
    });
  });

  it("writes a null it is sent, unlike a column it isn't", async () => {
    const clipId = await createClip();
    await db.query("update clips set crdt_state = 's', crdt_snapshot = 'n' where id = $1", [
      clipId,
    ]);
    await updateClipAt(clipId, 1, { content: "x", crdt_state: null });
    expect(await rowOf(clipId)).toMatchObject({
      content: "x",
      crdt_state: null,
      crdt_snapshot: "n",
    });
  });

  it("reads each kind of column it may change", async () => {
    const clipId = await createClip();
    const saveId = crypto.randomUUID();
    await updateClipAt(clipId, 1, {
      content: "c",
      crdt_state: "s",
      crdt_snapshot: "n",
      last_save_id: saveId,
      snapshot_version: 2,
      burn_after_read: true,
      burn_version: 3,
      expires_at: "2099-01-01T00:00:00Z",
      expiry_version: 4,
    });
    expect(await rowOf(clipId)).toMatchObject({
      content: "c",
      crdt_state: "s",
      crdt_snapshot: "n",
      last_save_id: saveId,
      snapshot_version: 2,
      burn_after_read: true,
      burn_version: 3,
      expires_at: new Date("2099-01-01T00:00:00Z"),
      expiry_version: 4,
      version: 2,
    });
  });

  it("takes the time from the database's clock", async () => {
    const clipId = await createClip();
    const { now } = await one<{ now: Date }>("select now() as now");
    freezeDbClock(new Date(now.getTime() + 60_000));
    await updateClipAt(clipId, 1, { burn_after_read: true });
    expect((await rowOf(clipId)).updated_at).toEqual(now);
  });

  it("answers null and changes nothing once the clip moved past the version", async () => {
    const clipId = await createClip();
    const before = await rowOf(clipId);
    expect(await updateClipAt(clipId, 2, { burn_after_read: true })).toBeNull();
    expect(await updateClipAt(crypto.randomUUID(), 1, { burn_after_read: true })).toBeNull();
    expect(await rowOf(clipId)).toEqual(before);
  });

  it.each(["version", "id", "slug", "owner_token_hash", "created_at", "updated_at", "nope"])(
    "refuses to change %s, which is the database's own",
    async (column) => {
      const clipId = await createClip();
      await expect(updateClipAt(clipId, 1, { [column]: null })).rejects.toMatchObject({
        code: "22023",
      });
    },
  );

  it.each(["encrypted", "key_id", "write_proof_hash"])(
    "refuses to change %s, which only a rekey moves, beside its slots",
    async (column) => {
      const clipId = await createClipInSlots();
      const value = column === "encrypted" ? false : "x";
      await expect(updateClipAt(clipId, 1, { [column]: value })).rejects.toMatchObject({
        code: "22023",
      });
    },
  );
});

describe("delete_clip", () => {
  it("deletes the clip and queues every confirmed file, a pending one's upload left queued", async () => {
    const clipId = await createClip();
    const done = await addFile(clipId);
    const pending = await addFile(clipId, { uploaded: false });

    const later = "2099-01-01T00:00:00Z";
    expect(await one(`select copypaste.delete_clip($1, $2) as ok`, [clipId, later])).toEqual({
      ok: true,
    });
    expect(await one("select count(*)::int as n from clips where id = $1", [clipId])).toEqual({
      n: 0,
    });
    expect(await dueAt(done.storage_path, `'${later}'`)).toBe(true);
    // No reader sees a pending file: its upload goes as its registration queued it; its key names
    // nothing.
    expect(await queued(pending.storage_path)).toBeUndefined();
    expect(await dueAt(uploadPathOf(pending.storage_path), UPLOAD_OBJECT_DUE)).toBe(true);
  });

  it("returns false for a clip that is already gone, so only one caller wins", async () => {
    const clipId = await createClip();
    expect(await one(`select copypaste.delete_clip($1) as ok`, [clipId])).toEqual({ ok: true });
    expect(await one(`select copypaste.delete_clip($1) as ok`, [clipId])).toEqual({ ok: false });
  });

  it("never brings an existing tombstone forward", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    await db.query(
      "insert into storage_gc (storage_path, delete_after) values ($1, '2099-01-01T00:00:00Z')",
      [file.storage_path],
    );
    await db.query("select copypaste.delete_clip($1)", [clipId]);
    expect(await dueAt(file.storage_path, "'2099-01-01T00:00:00Z'")).toBe(true);
  });
});

describe("burn_on_reveal", () => {
  it("returns an encrypted clip without its entry private key, with the entries it held", async () => {
    const clipId = await createClipInSlots();
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    await db.query("insert into clip_entries (clip_id, key_id, entry) values ($1, 'key-1', 'e')", [
      clipId,
    ]);
    const { burned } = await one<{ burned: Record<string, unknown> }>(
      "select copypaste.burn_on_reveal($1, 'key-1', now() + interval '10 minutes') as burned",
      [clipId],
    );
    expect(burned).toMatchObject({ entry_public_key: ENTRY_KEY.public_key, pending_entries: 1 });
    expect(burned).not.toHaveProperty("entry_private_key");
  });

  it("returns the clip as it was deleted, with its files, and queues them", async () => {
    const clipId = await createClip();
    await db.query("update clips set content = 'latest', burn_after_read = true where id = $1", [
      clipId,
    ]);
    const file = await addFile(clipId);
    const { burned, until } = await one<{
      burned: { content: string; clip_files: { id: string }[]; files_deleted_after: string };
      until: string;
    }>(
      `select copypaste.burn_on_reveal($1, null, now() + interval '10 minutes') as burned,
         to_jsonb(now() + interval '10 minutes') #>> '{}' as until`,
      [clipId],
    );
    expect(burned.content).toBe("latest");
    // When its files go: a reader's request, retried, gets links that end then.
    expect(burned.files_deleted_after).toBe(until);
    expect(burned.clip_files.map((f) => f.id)).toEqual([file.id]);
    // Kept as its reader's response: nothing the reader isn't shown, its creator's token least.
    for (const hidden of [
      "owner_token_hash",
      "write_proof_hash",
      "last_save_id",
      "crdt_snapshot",
    ]) {
      expect(burned).not.toHaveProperty(hidden);
    }
    expect(await maybeOne("select 1 from clips where id = $1", [clipId])).toBeUndefined();
    expect(await dueAt(file.storage_path, "now() + interval '10 minutes'")).toBe(true);
  });

  it("returns an encrypted clip with the slots its reader opens it through", async () => {
    const slot = keySlot("link");
    const clipId = await createClipInSlots([slot]);
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    const { burned } = await one<{ burned: Record<string, unknown> }>(
      "select copypaste.burn_on_reveal($1, 'key-1', now()) as burned",
      [clipId],
    );
    expect(burned.clip_key_slots).toEqual([
      { ...slot, key_id: "key-1", created_at: expect.any(String), seq: expect.any(Number) },
    ]);
    expect(burned).not.toHaveProperty("write_proof_hash");
    expect(
      await maybeOne("select 1 from clip_key_slots where clip_id = $1", [clipId]),
    ).toBeUndefined();
  });

  it("answers the updates on top of its state, oldest first", async () => {
    const clipId = await createClip();
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    await db.query(
      "insert into clip_updates (clip_id, seq, crdt_update) values ($1, 3, 'b'), ($1, 2, 'a')",
      [clipId],
    );
    const { burned } = await one<{ burned: { clip_updates: unknown[] } }>(
      "select copypaste.burn_on_reveal($1, null, now()) as burned",
      [clipId],
    );
    expect(burned.clip_updates).toEqual([
      { seq: 2, crdt_update: "a" },
      { seq: 3, crdt_update: "b" },
    ]);
  });

  it("keeps a clip whose burn-after-read was turned off after the reader saw it on", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    const { burned } = await one<{
      burned: { burn_after_read: boolean; clip_files: { id: string }[] };
    }>("select copypaste.burn_on_reveal($1, null, now()) as burned", [clipId]);
    expect(burned.burn_after_read).toBe(false);
    expect(burned).not.toHaveProperty("files_deleted_after");
    expect(burned.clip_files.map((f) => f.id)).toEqual([file.id]);
    expect(await one("select 1 as kept from clips where id = $1", [clipId])).toEqual({ kept: 1 });
  });

  describe("under the key the reader checked its passphrase against", () => {
    const KEY = "00000000-0000-4000-8000-0000000000b1";
    /** A burn-after-read clip under `keyId` (null: unencrypted). */
    async function burningUnder(keyId: string | null) {
      const clipId = await createClip();
      await db.query(
        `update clips set burn_after_read = true, encrypted = $2::text is not null, key_id = $2,
           ${keyedWhen("$2::text is not null")}
         where id = $1`,
        [clipId, keyId],
      );
      return clipId;
    }
    const burn = (clipId: string, expectKeyId: string | null) =>
      one<{ burned: { id: string } | null }>(
        "select copypaste.burn_on_reveal($1, $2, now(), $3) as burned",
        [clipId, expectKeyId, KEY],
      );
    const kept = () =>
      maybeOne<{ kept: number }>("select 1 as kept from clip_requests where idempotency_key = $1", [
        KEY,
      ]);

    /**
     * The reveal cases `burn_on_reveal` decides: a stranger's, on the clip it was shown, which
     * burns after reading. The route decides the rest before it calls `burn_on_reveal` (who may
     * read the text unrevealed, which clip the name holds).
     */
    const BURN_CASES = CHANGE_CASES.flatMap((c) =>
      c.change.kind === "reveal" &&
      c.clip?.burnAfterRead &&
      !c.clip.owner &&
      !c.names &&
      // Who may reveal an encrypted clip without its key's proof is the route's to refuse.
      (c.clip.keyId === undefined || c.clip.provesKey === true)
        ? [{ when: c.when, keyId: c.clip.keyId ?? null, ...c.change, outcome: c.outcome }]
        : [],
    );

    it("runs every case burn_on_reveal decides", () => {
      expect(BURN_CASES.map((c) => c.outcome).sort()).toEqual([
        "burned",
        "burned",
        "burned",
        "encryption",
        "encryption",
        "encryption",
      ]);
    });

    it.each(BURN_CASES)("answers $when: $outcome", async ({ keyId, expectKeyId, outcome }) => {
      const clipId = await burningUnder(keyId);
      const burning = burn(clipId, expectKeyId);
      if (outcome === "burned") {
        expect((await burning).burned?.id).toBe(clipId);
        expect(await maybeOne("select 1 from clips where id = $1", [clipId])).toBeUndefined();
        expect(await kept()).toEqual({ kept: 1 });
        return;
      }
      await expect(burning).rejects.toMatchObject({ code: "PT409", hint: outcome });
      expect(isRefusalCode(outcome)).toBe(true);
      expect(await one("select 1 as kept from clips where id = $1", [clipId])).toEqual({ kept: 1 });
      expect(await kept()).toBeUndefined();
    });

    it("reveals a clip no longer burning whatever key it was checked against", async () => {
      const clipId = await burningUnder(CHANGE_CASE.newKeyId);
      await db.query("update clips set burn_after_read = false where id = $1", [clipId]);
      expect((await burn(clipId, CHANGE_CASE.keyId)).burned?.id).toBe(clipId);
      expect(await one("select 1 as kept from clips where id = $1", [clipId])).toEqual({ kept: 1 });
    });
  });

  it("returns the updates the text holds past its state, oldest first", async () => {
    const clipId = await createClip();
    await append(clipId, "one");
    await append(clipId, "two", { after: 2 });
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    const { burned } = await one<{ burned: { clip_updates: { seq: number }[] } }>(
      "select copypaste.burn_on_reveal($1, null, now()) as burned",
      [clipId],
    );
    expect(burned.clip_updates.map((u) => u.seq)).toEqual([2, 3]);
    expect(await log(clipId)).toEqual([]);
  });

  it("returns null to a reader who lost the race", async () => {
    const clipId = await createClip();
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    await db.query("select copypaste.burn_on_reveal($1, null, now())", [clipId]);
    const { burned } = await one<{ burned: unknown }>(
      "select copypaste.burn_on_reveal($1, null, now()) as burned",
      [clipId],
    );
    expect(burned).toBeNull();
  });
});

describe("delete_expired_clip", () => {
  it("deletes a clip that has expired", async () => {
    const clipId = await createClip("now() - interval '1 second'");
    expect(await one("select copypaste.delete_expired_clip($1) as deleted", [clipId])).toEqual({
      deleted: true,
    });
    expect(await maybeOne("select 1 from clips where id = $1", [clipId])).toBeUndefined();
  });

  it("keeps a clip extended since the caller saw it expired, and one kept while in use", async () => {
    for (const expiry of ["now() + interval '15 minutes'", null]) {
      const clipId = await createClip(expiry);
      expect(await one("select copypaste.delete_expired_clip($1) as deleted", [clipId])).toEqual({
        deleted: false,
      });
    }
  });
});

describe("delete_clip_as_authorized", () => {
  const deleteAs = (clipId: string, burn: boolean) =>
    one<{ result: unknown }>(
      "select copypaste.delete_clip_as_authorized($1, $2, null, now()) as result",
      [clipId, burn],
    );
  const exists = async (clipId: string) =>
    (await one<{ n: number }>("select count(*)::int as n from clips where id = $1", [clipId])).n;

  it("deletes a clip still as authorized, queuing its files", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    expect(await deleteAs(clipId, false)).toEqual({
      result: { status: "ok", announce_on: subjectOf(clipId) },
    });
    expect(await exists(clipId)).toBe(0);
    expect(await dueAt(file.storage_path, "now()")).toBe(true);
  });

  it("returns the channels its devices were on as it was deleted, its links' included", async () => {
    const clipId = await createClip();
    const { link_id: read } = await addLink(clipId, link("read"));
    const { link_id: write } = await addLink(clipId, link("write"));
    const { result } = await deleteAs(clipId, false);
    expect(result).toEqual({
      status: "ok",
      announce_on: subjectOf(clipId, {
        clip_links: [
          { link_id: String(read), kind: "read" },
          { link_id: String(write), kind: "write" },
        ],
      }),
    });
  });

  it("keeps a clip whose burn-after-read changed since, for the caller to authorize again", async () => {
    const clipId = await createClip();
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    expect(await deleteAs(clipId, false)).toEqual({ result: { status: "changed" } });
    expect(await exists(clipId)).toBe(1);
  });

  it("keeps a clip whose burn-after-read was turned off since, too", async () => {
    const clipId = await createClip();
    expect(await deleteAs(clipId, true)).toEqual({ result: { status: "changed" } });
    expect(await exists(clipId)).toBe(1);
  });

  it("isn't held back by a text save", async () => {
    const clipId = await createClip();
    await db.query("update clips set content = 'typed', version = version + 1 where id = $1", [
      clipId,
    ]);
    expect(await deleteAs(clipId, false)).toMatchObject({ result: { status: "ok" } });
  });

  it("reports a clip that is already gone", async () => {
    const clipId = await createClip();
    await deleteAs(clipId, false);
    expect(await deleteAs(clipId, false)).toEqual({ result: { status: "gone" } });
  });
});

type Appended = {
  status: string;
  clip?: {
    version: number;
    created_at?: string;
    content?: string;
    crdt_state?: string;
    crdt_snapshot?: string | null;
    last_save_id?: string;
    clip_files?: { id: string }[];
    clip_updates?: { seq: number; crdt_update: string }[];
  };
  missed?: { seq: number; crdt_update: string }[];
  log?: { updates: number; bytes: number };
};

const append = async (
  clipId: string,
  update: string,
  {
    after = 1,
    burn = false,
    keyId = null as string | null,
    maxUpdates = MAX_LOG_UPDATES,
    maxBytes = MAX_STORED_CRDT_STATE_BYTES,
    saveId = crypto.randomUUID(),
    beside = null as string | null,
  } = {},
) =>
  (
    await one<{ r: Appended }>(
      "select copypaste.append_clip_update_as_authorized($1, $2, $3, $4, $5, $6, $7, $8, $9) as r",
      [clipId, burn, keyId, after, update, maxUpdates, maxBytes, saveId, beside],
    )
  ).r;

const lastSave = async (clipId: string) =>
  (await one<{ id: string | null }>("select last_save_id as id from clips where id = $1", [clipId]))
    .id;

/** A whole save of the text over the clip's version, as the API writes one. */
const saveWhole = (clipId: string, saveId: string | null = crypto.randomUUID()) =>
  db.query(
    `update clips set content = 'whole', crdt_state = 'STATE', crdt_snapshot = 'SNAP',
       snapshot_version = version + 1, version = version + 1, last_save_id = $2
     where id = $1`,
    [clipId, saveId],
  );

const log = async (clipId: string) =>
  (
    await db.query<{ seq: number; crdt_update: string }>(
      "select seq, crdt_update from clip_updates where clip_id = $1 order by seq",
      [clipId],
    )
  ).rows;

describe("append_clip_update_as_authorized", () => {
  it("appends the update at the next version, answering the clip without its text", async () => {
    const clipId = await createClip();
    const res = await append(clipId, "AAA");
    expect(res).toMatchObject({ status: "ok", missed: [], log: { updates: 1, bytes: 3 } });
    expect(res.clip?.version).toBe(2);
    expect(res.clip).not.toHaveProperty("content");
    expect(res.clip).not.toHaveProperty("crdt_state");
    expect(await log(clipId)).toEqual([{ seq: 2, crdt_update: "AAA" }]);
  });

  it("answers with the clip's files as of the version it moved the clip to", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    const res = await append(clipId, "AAA");
    expect(res.clip?.clip_files?.map((f) => f.id)).toEqual([file.id]);
  });

  it("brings the updates saved since the version the device held, oldest first", async () => {
    const clipId = await createClip();
    await append(clipId, "one");
    await append(clipId, "two", { after: 2 });
    const res = await append(clipId, "mine");
    expect(res.missed).toEqual([
      { seq: 2, crdt_update: "one" },
      { seq: 3, crdt_update: "two" },
    ]);
    expect(res.clip?.version).toBe(4);
  });

  it("stores nothing behind a fold, answering what the device lacks to catch up", async () => {
    const clipId = await createClip();
    await append(clipId, "one");
    await saveWhole(clipId);
    await append(clipId, "two", { after: 3 });
    const behind = await append(clipId, "mine", { after: 1 });
    expect(behind).toMatchObject({
      status: "behind",
      clip: {
        version: 4,
        crdt_snapshot: "SNAP",
        clip_updates: [{ seq: 4, crdt_update: "two" }],
      },
    });
    expect(behind.clip?.created_at).toEqual(expect.any(String));
    expect(behind.clip).not.toHaveProperty("content");
    expect(behind.clip).not.toHaveProperty("crdt_state");
    expect(behind.clip).not.toHaveProperty("last_save_id");
    expect(await log(clipId)).toEqual([{ seq: 4, crdt_update: "two" }]);
    expect((await append(clipId, "mine", { after: 9 })).status).toBe("behind");
    expect(await append(clipId, "mine", { after: 4 })).toMatchObject({ status: "ok" });
  });

  it("goes over the version before its own save in flight beside it", async () => {
    const clipId = await createClip();
    const inFlight = crypto.randomUUID();
    await saveWhole(clipId, inFlight);
    // Sent over version 1 as the save in flight was, which alone wrote since.
    const beside = await append(clipId, "newer", { after: 1, beside: inFlight });
    expect(beside).toMatchObject({ status: "ok", missed: [], clip: { version: 3 } });
  });

  it.each(BESIDE_SAVE_CASES)(
    "counts its own save beside it as merged when $when: $counts",
    async ({ lastSaveIsBeside, versionsSince, stateStored, counts }) => {
      const clipId = await createClip();
      const inFlight = crypto.randomUUID();
      for (let since = 1; since < versionsSince; since++) await append(clipId, "theirs");
      await saveWhole(clipId, lastSaveIsBeside ? inFlight : crypto.randomUUID());
      if (!stateStored) {
        await db.query("update clips set crdt_state = null, crdt_snapshot = null where id = $1", [
          clipId,
        ]);
      }
      const res = await append(clipId, "newer", { after: 1, beside: inFlight });
      expect(res.status).toBe(counts ? "ok" : "behind");
    },
  );

  it("records the save that wrote the version, forgotten by any other change", async () => {
    const clipId = await createClip();
    const saveId = crypto.randomUUID();
    await append(clipId, "one", { saveId });
    expect(await lastSave(clipId)).toBe(saveId);
    await db.query(
      "update clips set expires_at = null, kept_days = 3, version = version + 1 where id = $1",
      [clipId],
    );
    expect(await lastSave(clipId)).toBeNull();
    await append(clipId, "two", { after: 3, saveId });
    await db.query("update clips set expires_at = null, kept_days = 3 where id = $1", [clipId]);
    expect(await lastSave(clipId)).toBe(saveId);
    const file = await addFile(clipId, { uploaded: false });
    expect((await confirmUpload(clipId, file.id)).status).toBe("ok");
    expect(await lastSave(clipId)).toBeNull();
  });

  it("appends only while burn-after-read is as authorized", async () => {
    const clipId = await createClip();
    expect(await append(clipId, "x", { burn: true })).toEqual({ status: "changed" });
    expect(await log(clipId)).toEqual([]);
  });

  it("appends only under the clip's key, or none for a plain clip", async () => {
    const clipId = await createClip();
    expect(await append(clipId, "x", { keyId: "keyid-1" })).toEqual({ status: "encryption" });
    await db.query(`update clips set ${IN_SLOTS}, key_id = 'keyid-1' where id = $1`, [clipId]);
    expect(await append(clipId, "x")).toEqual({ status: "encryption" });
    expect(await append(clipId, "x", { keyId: "keyid-2" })).toEqual({ status: "encryption" });
    expect(await append(clipId, "x", { keyId: "keyid-1" })).toMatchObject({ status: "ok" });
  });

  it("is refused past the updates or bytes the text may hold beyond its state", async () => {
    const clipId = await createClip();
    await append(clipId, "aaaa", { maxUpdates: 2, maxBytes: 10 });
    expect(await append(clipId, "bbbbbbb", { after: 2, maxUpdates: 2, maxBytes: 10 })).toEqual({
      status: "full",
    });
    await append(clipId, "bb", { after: 2, maxUpdates: 2, maxBytes: 10 });
    expect(await append(clipId, "c", { after: 3, maxUpdates: 2, maxBytes: 10 })).toEqual({
      status: "full",
    });
  });

  it("reports a clip that no longer exists", async () => {
    expect(await append(crypto.randomUUID(), "x")).toEqual({ status: "gone" });
  });
});

describe("clip_updates", () => {
  it("go once folded into the state, by the update that folds them", async () => {
    const clipId = await createClip();
    await append(clipId, "one");
    await append(clipId, "two", { after: 2 });
    await db.query("update clips set snapshot_version = 2 where id = $1", [clipId]);
    expect(await log(clipId)).toEqual([{ seq: 3, crdt_update: "two" }]);
  });

  it("go with their clip", async () => {
    const clipId = await createClip();
    await append(clipId, "one");
    await db.query("delete from clips where id = $1", [clipId]);
    expect(await log(clipId)).toEqual([]);
  });

  it("hold an update up to the largest state, encrypted", async () => {
    const clipId = await createClip();
    const insert = (length: number) =>
      db.query("insert into clip_updates (clip_id, seq, crdt_update) values ($1, $2, $3)", [
        clipId,
        length,
        "x".repeat(length),
      ]);
    await insert(MAX_STORED_CRDT_STATE_BYTES);
    await expect(insert(MAX_STORED_CRDT_STATE_BYTES + 1)).rejects.toThrow(/clip_updates_size/);
  });
});

describe("append_clip_update_as_authorized by the append cases", () => {
  /** A clip as the case finds it, its log holding an update for each version it names. */
  const clipOf = async (clip: AppendCaseClip) => {
    const clipId = await createClip();
    await db.query(
      `update clips set version = $2, snapshot_version = $3, encrypted = $4,
         key_id = case when $4 then $5 end, ${keyedWhen("$4")}
       where id = $1`,
      [clipId, clip.version, clip.foldedAt, clip.encrypted ?? false, SAVE_CASE.keyId],
    );
    for (const seq of clip.log) {
      await db.query("insert into clip_updates (clip_id, seq, crdt_update) values ($1, $2, $3)", [
        clipId,
        seq,
        loggedUpdate(seq),
      ]);
    }
    return clipId;
  };
  const STATUS = { behind: "stale", encryption: "encryption", full: "logFull" } as const;

  it.each(APPEND_CASES)("answers $when", async ({ clip, append: body, outcome }) => {
    const clipId = await clipOf(clip);
    const res = await append(clipId, updateOf(body.bytes), {
      after: body.after,
      keyId: keyIdOf(body, clip),
      maxUpdates: APPEND_LIMITS.updates,
      maxBytes: APPEND_LIMITS.bytes,
    });
    const answered =
      res.status === "ok"
        ? { missed: (res.missed ?? []).map((u) => seqOf(u.crdt_update)) }
        : STATUS[res.status as keyof typeof STATUS];
    expect(answered).toEqual(outcome);
  });
});
