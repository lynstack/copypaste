import { copyPathOf, uploadPathOf } from "@copypaste/core/files";
import { SITE_LIMIT_BOUNDS, IDEMPOTENCY_KEY_TTL_HOURS } from "@copypaste/core/limits";
import { LIVE_FILE_CASES, type LiveFileCase } from "@copypaste/core/live-file-cases";
import {
  keyIdOf,
  SAVE_CASE,
  UPLOAD_CASES,
  UPLOAD_LIMITS,
  REGISTER_AGAIN_CASES,
  AUTHORIZED_KEY_CASES,
  KEYED_WRITES,
  type KeyedWrite,
} from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { addLink, link } from "./link-db.ts";
import { keptRequest, REQUEST_KEY } from "./request-db.ts";
import {
  COPY_WINDOW,
  FILE_DAYS,
  db,
  one,
  maybeOne,
  createClip,
  addFile,
  beginCopy,
  confirmUpload,
  dueAt,
  freezeDbClock,
  queued,
  registerFile,
  setupMigratedDb,
  UPLOAD_OBJECT_DUE,
  atCommit,
  createClipInSlots,
  IN_SLOTS,
  keySlot,
  subjectOf,
  WRAPPED_KEY,
} from "./test-db.ts";

setupMigratedDb();

const FILE_DAYS_BOUNDS = SITE_LIMIT_BOUNDS.fileLifetimeDays;

const versionOf = (clipId: string) =>
  one<{ version: number }>("select version from clips where id = $1", [clipId]).then(
    (r) => r.version,
  );

const burn = (clipId: string) =>
  db.query("update clips set burn_after_read = true where id = $1", [clipId]);

describe("register_clip_file_as_authorized", () => {
  const encrypt = (clipId: string, keyId: string) =>
    db.query(`update clips set ${IN_SLOTS}, key_id = $2 where id = $1`, [clipId, keyId]);

  it("accepts only files encrypted with the clip's key, or plain files for a plain clip", async () => {
    const clipId = await createClip();
    const under = (keyId: string) => ({ keyId, wrappedKey: WRAPPED_KEY });
    expect(await registerFile(clipId, under("keyid-1"))).toBe("encryption");
    await encrypt(clipId, "keyid-1");
    expect(await registerFile(clipId, { keyId: null })).toBe("encryption");
    expect(await registerFile(clipId, under("keyid-2"))).toBe("encryption");
    expect(await registerFile(clipId, under("keyid-1"))).toBe("ok");
  });

  it("registers uploads up to the limit, each to be confirmed by its deadline", async () => {
    const clipId = await createClip();
    const fileId = crypto.randomUUID();
    expect(await registerFile(clipId, { fileId })).toBe("ok");
    // The object its upload link writes goes once an upload begun by that deadline can no longer
    // complete, whatever happens; the file's key names none until a confirmation copies one there.
    expect(await dueAt(uploadPathOf(`${clipId}/${fileId}`), UPLOAD_OBJECT_DUE)).toBe(true);
    expect(await queued(`${clipId}/${fileId}`)).toBeUndefined();
    expect(
      await one(
        "select confirm_by = now() + interval '30 minutes' as due from clip_files where id = $1",
        [fileId],
      ),
    ).toEqual({ due: true });
    expect(await registerFile(clipId)).toBe("ok");
    expect(await registerFile(clipId)).toBe("full");
  });

  it("registers a file while the site's file storage, this one included, fits its room", async () => {
    // The register helper's file is 5 bytes; a pending upload counts by its declared size.
    const clipId = await createClip();
    await addFile(await createClip(), { size: 10 });
    await addFile(clipId, { uploaded: false, size: 10 });
    expect(await registerFile(clipId, { maxStoredBytes: 25 })).toBe("ok");
    expect(await registerFile(clipId, { maxStoredBytes: 29, maxFiles: 10 })).toBe("storageFull");
    expect(await registerFile(clipId, { maxStoredBytes: 30, maxFiles: 10 })).toBe("ok");
  });

  it("counts in the site's room what the store still holds until the cleanup deletes it", async () => {
    // Filled, emptied by removing the file, then filled again: its object is still stored.
    const clipId = await createClip();
    const file = await addFile(clipId, { size: 100 });
    expect(await registerFile(clipId, { maxStoredBytes: 100 })).toBe("storageFull");
    await db.query("select copypaste.remove_clip_file_as_authorized($1, false, null, $2)", [
      clipId,
      file.id,
    ]);
    expect(await registerFile(clipId, { maxStoredBytes: 100 })).toBe("storageFull");
    // Deleted from the store and forgotten, as a removal does once it deletes it.
    await db.query("select copypaste.forget_storage_objects($1)", [[file.storage_path]]);
    expect(await registerFile(clipId, { maxStoredBytes: 100 })).toBe("ok");
  });

  it("counts a file past its expiry, and its clip's, until the cleanup deletes its object", async () => {
    const clipId = await createClip("now() - interval '1 second'");
    await addFile(clipId, { size: 100, expiresAt: "now() - interval '1 second'" });
    const other = await createClip();
    expect(await registerFile(other, { maxStoredBytes: 100 })).toBe("storageFull");
    await db.query("select copypaste.reclaim_expired()");
    expect(await registerFile(other, { maxStoredBytes: 100 })).toBe("storageFull");
  });

  it("stops counting toward the clip's file limit uploads that can no longer be confirmed", async () => {
    const clipId = await createClip();
    await addFile(clipId, { uploaded: false, confirmBy: "now() - interval '1 second'" });
    await addFile(clipId, { uploaded: false, confirmBy: "now() - interval '1 second'" });
    expect(await registerFile(clipId)).toBe("ok");
  });

  it("registers nothing once burn-after-read changed", async () => {
    const clipId = await createClip();
    await burn(clipId);
    const fileId = crypto.randomUUID();
    expect(await registerFile(clipId, { fileId })).toBe("changed");
    expect(await queued(uploadPathOf(`${clipId}/${fileId}`))).toBeUndefined();
  });

  it("reports a clip that no longer exists", async () => {
    expect(await registerFile(crypto.randomUUID())).toBe("gone");
  });
});

describe("register_clip_file_as_authorized of a file's own key", () => {
  /** A clip of each kind: unencrypted (`plain`), or encrypted under "key-1". */
  const CLIP = {
    plain: () => createClip(),
    encrypted: () => createClipInSlots(),
  } as const;

  const NONE = { key_id: null, wrapped_key: null };
  const UNDER_KEY_1 = { key_id: "key-1", wrapped_key: WRAPPED_KEY };
  // `stored`: the row's key columns once registered; undefined when refused, registering none.
  it.each([
    { clip: "plain", keyId: null, wrappedKey: null, outcome: "ok", stored: NONE },
    { clip: "plain", keyId: null, wrappedKey: WRAPPED_KEY, outcome: "encryption" },
    {
      clip: "encrypted",
      keyId: "key-1",
      wrappedKey: WRAPPED_KEY,
      outcome: "ok",
      stored: UNDER_KEY_1,
    },
    { clip: "encrypted", keyId: "key-1", wrappedKey: null, outcome: "encryption" },
    { clip: "encrypted", keyId: "key-2", wrappedKey: WRAPPED_KEY, outcome: "encryption" },
    { clip: "encrypted", keyId: null, wrappedKey: null, outcome: "encryption" },
  ] as const)(
    "a $clip clip's file under key $keyId, wrapped key $wrappedKey: $outcome",
    async ({ clip, keyId, wrappedKey, outcome, ...expected }) => {
      const clipId = await CLIP[clip]();
      const fileId = crypto.randomUUID();
      expect(await registerFile(clipId, { fileId, keyId, wrappedKey })).toBe(outcome);
      await atCommit();
      expect(
        await maybeOne("select key_id, wrapped_key from clip_files where id = $1", [fileId]),
      ).toEqual("stored" in expected ? expected.stored : undefined);
    },
  );
});

describe("clips_encryption_changes_without_files", () => {
  /** Sets the clip's key columns as `set` gives them, for the clip `clipId`, which has a file. */
  const rekeyWithAFile = async (clipId: string, set: string) => {
    await addFile(clipId);
    return db.query(`update clips set ${set} where id = $1`, [clipId]);
  };
  const OFF =
    "encrypted = false, key_id = null, write_proof_hash = null, " +
    "entry_public_key = null, entry_private_key = null";

  it.each([
    ["turning off an encrypted clip", () => createClipInSlots(), OFF],
    ["encrypting a plain clip", () => createClip(), `${IN_SLOTS}, key_id = 'key-2'`],
  ])("refuses %s while it has live files", async (_case, clip, set) => {
    await expect(rekeyWithAFile(await clip(), set)).rejects.toMatchObject({
      code: "PT409",
      hint: "filesBlockEncryption",
    });
  });

  it("lets an encrypted clip take another such key with live files", async () => {
    const clipId = await createClipInSlots();
    await rekeyWithAFile(clipId, "key_id = 'key-2'");
    await db.query("delete from clip_key_slots where clip_id = $1", [clipId]);
    await db.query(
      `insert into clip_key_slots (clip_id, key_id, slot_id, kind, salt, wrapped_root, sealed_secret)
       select $1, 'key-2', s.slot_id, s.kind, s.salt, s.wrapped_root, s.sealed_secret
       from jsonb_populate_record(null::clip_key_slots, $2::jsonb) s`,
      [clipId, JSON.stringify(keySlot("link"))],
    );
    await atCommit();
    expect(await one("select key_id from clips where id = $1", [clipId])).toEqual({
      key_id: "key-2",
    });
  });
});

describe("remove_clip_file_as_authorized", () => {
  const removeAs = (clipId: string, burnAfterRead: boolean, fileId: string) =>
    one<{ result: { status: string; version?: number; announce_on?: unknown } }>(
      "select copypaste.remove_clip_file_as_authorized($1, $2, null, $3) as result",
      [clipId, burnAfterRead, fileId],
    ).then((r) => r.result);

  it("removes the file of a clip as authorized, queues its object, and moves the version on", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    expect(await removeAs(clipId, false, file.id)).toEqual({
      status: "ok",
      version: 2,
      announce_on: subjectOf(clipId),
    });
    expect(await versionOf(clipId)).toBe(2);
    expect(await dueAt(file.storage_path, "now()")).toBe(true);
    expect(await removeAs(clipId, false, file.id)).toEqual({ status: "gone" });
    expect(await versionOf(clipId)).toBe(2);
  });

  it("moves no version for a pending upload, which no load shows, nor queues its key", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId, { uploaded: false });
    const { copyPath } = await beginCopy(clipId, file.id);
    expect(await removeAs(clipId, false, file.id)).toEqual({
      status: "ok",
      version: 1,
      announce_on: subjectOf(clipId),
    });
    expect(await versionOf(clipId)).toBe(1);
    // No object is at its key; its upload's and its copy's go as queued.
    expect(await queued(file.storage_path)).toBeUndefined();
    expect(await dueAt(uploadPathOf(file.storage_path), UPLOAD_OBJECT_DUE)).toBe(true);
    expect(await dueAt(copyPath, `now() + interval '${COPY_WINDOW}'`)).toBe(true);
  });

  it("returns the channels the clip's devices are on, its read links' included", async () => {
    const clipId = await createClip();
    const { link_id } = await addLink(clipId, link("read"));
    const file = await addFile(clipId);
    expect((await removeAs(clipId, false, file.id)).announce_on).toEqual(
      subjectOf(clipId, { clip_links: [{ link_id: String(link_id), kind: "read" }] }),
    );
  });

  it("keeps the file once burn-after-read changed", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    await burn(clipId);
    expect(await removeAs(clipId, false, file.id)).toEqual({ status: "changed" });
    expect(await queued(file.storage_path)).toBeUndefined();
  });

  it("removes only a file of that clip", async () => {
    const clipId = await createClip();
    const other = await addFile(await createClip());
    expect(await removeAs(clipId, false, other.id)).toEqual({ status: "gone" });
  });
});

/** Registers a pending upload to be confirmed by `confirmBy`, its upload queued until then. */
const pendingUpload = (clipId: string, confirmBy = "now() + interval '30 minutes'") =>
  addFile(clipId, { uploaded: false, confirmBy });

describe("remove_pending_clip_file_as_authorized", () => {
  const removePendingAs = (clipId: string, burnAfterRead: boolean, fileId: string) =>
    one<{ result: string }>(
      "select copypaste.remove_pending_clip_file_as_authorized($1, $2, null, $3) as result",
      [clipId, burnAfterRead, fileId],
    ).then((r) => r.result);
  const fileIds = (clipId: string) =>
    db
      .query<{ id: string }>("select id from clip_files where clip_id = $1", [clipId])
      .then((r) => r.rows.map((row) => row.id));

  it("removes a pending upload, leaving the version and its objects' tombstones", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId, { uploaded: false });
    const { copyPath } = await beginCopy(clipId, file.id);
    expect(await removePendingAs(clipId, false, file.id)).toBe("ok");
    expect(await fileIds(clipId)).toEqual([]);
    expect(await versionOf(clipId)).toBe(1);
    expect(await dueAt(uploadPathOf(file.storage_path), UPLOAD_OBJECT_DUE)).toBe(true);
    expect(await dueAt(copyPath, `now() + interval '${COPY_WINDOW}'`)).toBe(true);
  });

  it("keeps a file a confirmation stored meanwhile, queuing nothing", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    expect(await removePendingAs(clipId, false, file.id)).toBe("confirmed");
    expect(await fileIds(clipId)).toEqual([file.id]);
    expect(await queued(file.storage_path)).toBeUndefined();
    expect(await versionOf(clipId)).toBe(1);
  });

  it("keeps the upload once burn-after-read changed", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId, { uploaded: false });
    await burn(clipId);
    expect(await removePendingAs(clipId, false, file.id)).toBe("changed");
    expect(await fileIds(clipId)).toEqual([file.id]);
  });

  it("removes only a file of that clip, and reports a clip that is gone", async () => {
    const clipId = await createClip();
    const other = await addFile(await createClip(), { uploaded: false });
    expect(await removePendingAs(clipId, false, other.id)).toBe("gone");
    expect(await removePendingAs(crypto.randomUUID(), false, other.id)).toBe("gone");
  });
});

describe("is_copy_path_of", () => {
  const base = `${crypto.randomUUID()}/${crypto.randomUUID()}`;
  const attempt = crypto.randomUUID();
  it.each([
    ["a copy of the file (copyPathOf)", true, copyPathOf(base, attempt), base],
    ["the file's upload (uploadPathOf)", false, uploadPathOf(base), base],
    ["the file's own key", false, base, base],
    ["a copy of another file", false, copyPathOf(`${base}0`, attempt), base],
    ["the attempt past another mark than a dot", false, `${base}_${attempt}`, base],
    ["a key past a copy's", false, `${copyPathOf(base, attempt)}/x`, base],
  ])("%s: valid %s", async (_, valid, copyPath, storagePath) => {
    expect(
      await one("select copypaste.is_copy_path_of($1, $2) as valid", [copyPath, storagePath]),
    ).toEqual({ valid });
  });
});

/** What the site's files take in the store (`file_storage_bytes`), in bytes. */
const storageBytes = () =>
  one<{ bytes: string }>("select copypaste.file_storage_bytes()::text as bytes").then((r) =>
    Number(r.bytes),
  );
const queuedSize = (path: string) =>
  one<{ size: string }>("select size::text from storage_gc where storage_path = $1", [path]).then(
    (r) => Number(r.size),
  );

describe("begin_clip_file_copy_as_authorized", () => {
  it("queues the copy's key until the upload's deadline, when a copy lands before it", async () => {
    const clipId = await createClip();
    const deadline = `now() + interval '${COPY_WINDOW}' + interval '1 second'`;
    const file = await pendingUpload(clipId, deadline);
    const { result, copyPath } = await beginCopy(clipId, file.id);
    expect(result).toBe("ok");
    expect(await dueAt(copyPath, deadline)).toBe(true);
    expect(await versionOf(clipId)).toBe(1);
  });

  it("queues the copy's key past its deadline, as long as a copy may take to land", async () => {
    const clipId = await createClip();
    const file = await pendingUpload(clipId, "now() + interval '1 second'");
    const { result, copyPath } = await beginCopy(clipId, file.id);
    expect(result).toBe("ok");
    expect(await dueAt(copyPath, `now() + interval '${COPY_WINDOW}'`)).toBe(true);
  });

  it.each([
    ["confirmed", "a file stored already", async (clipId: string) => addFile(clipId)],
    [
      "expired",
      "an upload past its deadline",
      async (clipId: string) => pendingUpload(clipId, "now() - interval '1 second'"),
    ],
    ["gone", "a file of another clip", async () => pendingUpload(await createClip())],
  ])("answers %s for %s, queuing nothing", async (status, _, add) => {
    const clipId = await createClip();
    const file = await add(clipId);
    const { result, copyPath } = await beginCopy(clipId, file.id);
    expect(result).toBe(status);
    expect(await queued(copyPath)).toBeUndefined();
  });

  it("raises for a key that is no copy of the file, queuing nothing", async () => {
    const clipId = await createClip();
    const file = await pendingUpload(clipId);
    const other = await addFile(clipId);
    await expect(
      db.query("select copypaste.begin_clip_file_copy_as_authorized($1, false, null, $2, $3, $4)", [
        clipId,
        file.id,
        other.storage_path,
        COPY_WINDOW,
      ]),
    ).rejects.toMatchObject({ code: "22023" });
    expect(await queued(other.storage_path)).toBeUndefined();
  });

  it("queues nothing once burn-after-read changed, nor for a clip that is gone", async () => {
    const clipId = await createClip();
    const file = await pendingUpload(clipId);
    await burn(clipId);
    const changed = await beginCopy(clipId, file.id);
    expect(changed.result).toBe("changed");
    expect(await queued(changed.copyPath)).toBeUndefined();
    expect((await beginCopy(crypto.randomUUID(), file.id)).result).toBe("gone");
  });
});

describe("confirm_clip_file_as_authorized", () => {
  const confirmAt = (clipId: string, fileId: string, copyPath: string, burnAfterRead = false) =>
    one<{ result: { status: string; file?: { uploaded: boolean; size: number } } }>(
      `select copypaste.confirm_clip_file_as_authorized($1, $2, null, $3, $4, 42, ${FILE_DAYS}) as result`,
      [clipId, burnAfterRead, fileId, copyPath],
    ).then((r) => r.result);
  /** A pending upload of a new clip, and the key a confirmation began to copy it to. */
  async function begun(confirmBy?: string) {
    const clipId = await createClip();
    const file = await pendingUpload(clipId, confirmBy);
    const { copyPath } = await beginCopy(clipId, file.id);
    return { clipId, file, copyPath };
  }
  const storedAt = (fileId: string) =>
    one<{ storage_path: string; uploaded: boolean }>(
      "select storage_path, uploaded from clip_files where id = $1",
      [fileId],
    );

  it("records the copy's key and size, lifts its tombstone and moves the version on", async () => {
    const { clipId, file, copyPath } = await begun();
    expect(await confirmAt(clipId, file.id, copyPath)).toMatchObject({
      status: "ok",
      file: { uploaded: true, size: 42, storage_path: copyPath },
      version: 2,
      announce_on: subjectOf(clipId),
    });
    expect(await versionOf(clipId)).toBe(2);
    expect(await storedAt(file.id)).toEqual({ storage_path: copyPath, uploaded: true });
    expect(await queued(copyPath)).toBeUndefined();
  });

  it("keeps the key first confirmed when a second confirmation raced it", async () => {
    const { clipId, file, copyPath: first } = await begun();
    const { copyPath: second } = await beginCopy(clipId, file.id);
    expect(await confirmAt(clipId, file.id, first)).toMatchObject({ status: "ok", version: 2 });
    expect(await confirmAt(clipId, file.id, second)).toMatchObject({
      status: "ok",
      file: { storage_path: first },
      version: 2,
    });
    expect(await storedAt(file.id)).toEqual({ storage_path: first, uploaded: true });
    // The second copy, which no row names, still goes once it can no longer be written.
    expect(await dueAt(second, `now() + interval '${COPY_WINDOW}'`)).toBe(true);
  });

  it("gives the file its expiry, the days given past the confirmation", async () => {
    const { clipId, file, copyPath } = await begun();
    await confirmAt(clipId, file.id, copyPath);
    expect(
      await one(
        `select expires_at = now() + make_interval(days => $2) as due from clip_files where id = $1`,
        [file.id, FILE_DAYS],
      ),
    ).toEqual({ due: true });
  });

  it("keeps the expiry of a file confirmed already when the confirm is sent again", async () => {
    const { clipId, file, copyPath } = await begun();
    await confirmAt(clipId, file.id, copyPath);
    const expiry = () =>
      one<{ at: string }>("select expires_at::text as at from clip_files where id = $1", [
        file.id,
      ]).then((r) => r.at);
    const first = await expiry();
    freezeDbClock(new Date(Date.now() + 60_000));
    await confirmAt(clipId, file.id, copyPath);
    expect(await expiry()).toBe(first);
  });

  it.each([
    [FILE_DAYS_BOUNDS.min - 1, false],
    [FILE_DAYS_BOUNDS.min, true],
    [FILE_DAYS_BOUNDS.max, true],
    [FILE_DAYS_BOUNDS.max + 1, false],
  ])("takes %i days within the bounds a site may set: %s", async (days, taken) => {
    const { clipId, file, copyPath } = await begun();
    const confirm = db.query(
      "select copypaste.confirm_clip_file_as_authorized($1, false, null, $2, $3, 5, $4)",
      [clipId, file.id, copyPath, days],
    );
    if (taken) await confirm;
    else await expect(confirm).rejects.toMatchObject({ code: "23514" });
  });

  it("keeps the tombstone of the upload's own object, which only a copy replaces", async () => {
    const clipId = await createClip();
    const fileId = crypto.randomUUID();
    expect(await registerFile(clipId, { fileId })).toBe("ok");
    const { copyPath } = await beginCopy(clipId, fileId);
    expect(await confirmAt(clipId, fileId, copyPath)).toMatchObject({ status: "ok" });
    expect(await queued(copyPath)).toBeUndefined();
    const path = `${clipId}/${fileId}`;
    expect(await dueAt(uploadPathOf(path), UPLOAD_OBJECT_DUE)).toBe(true);
  });

  it("counts a confirmed file and its upload, which its link may write again", async () => {
    const clipId = await createClip();
    const fileId = crypto.randomUUID();
    expect(await registerFile(clipId, { fileId })).toBe("ok");
    // Registered: its upload, by the size declared (the helper's 5 bytes); begun: and a copy.
    expect(await storageBytes()).toBe(5);
    const { copyPath } = await beginCopy(clipId, fileId);
    expect(await storageBytes()).toBe(10);
    await confirmAt(clipId, fileId, copyPath);
    // The file at the size confirmed (42), and its upload's tombstone kept at the size declared.
    expect(await storageBytes()).toBe(47);
    expect(await queuedSize(uploadPathOf(`${clipId}/${fileId}`))).toBe(5);
  });

  it("keeps a removed file's upload counted, as its link may write it again", async () => {
    // Confirmed, removed and its copy forgotten: what the link may write again stays counted.
    const clipId = await createClip();
    const fileId = crypto.randomUUID();
    expect(await registerFile(clipId, { fileId })).toBe("ok");
    const { copyPath } = await beginCopy(clipId, fileId);
    await confirmAt(clipId, fileId, copyPath);
    await db.query("select copypaste.remove_clip_file_as_authorized($1, false, null, $2)", [
      clipId,
      fileId,
    ]);
    await db.query("select copypaste.forget_storage_objects($1)", [[copyPath]]);
    expect(await storageBytes()).toBe(5);
    expect(await registerFile(clipId, { maxStoredBytes: 9 })).toBe("storageFull");
  });

  it("leaves the upload pending once burn-after-read changed", async () => {
    const { clipId, file, copyPath } = await begun();
    await burn(clipId);
    expect(await confirmAt(clipId, file.id, copyPath)).toEqual({ status: "changed" });
    expect(await dueAt(copyPath, `now() + interval '${COPY_WINDOW}'`)).toBe(true);
    expect((await storedAt(file.id)).uploaded).toBe(false);
  });

  it("refuses an upload whose deadline passed while it was copied, or waited for the lock", async () => {
    const due = new Date(Date.now() + 60_000);
    const { clipId, file, copyPath } = await begun(`'${due.toISOString()}'::timestamptz`);
    freezeDbClock(due);
    expect(await confirmAt(clipId, file.id, copyPath)).toEqual({ status: "expired" });
    expect(await versionOf(clipId)).toBe(1);
  });

  it("refuses a copy whose tombstone a cleanup claimed, its deadline not yet passed", async () => {
    const { clipId, file, copyPath } = await begun();
    await db.query("update storage_gc set claimed_at = now() where storage_path = $1", [copyPath]);
    expect(await confirmAt(clipId, file.id, copyPath)).toEqual({ status: "expired" });
    expect((await storedAt(file.id)).uploaded).toBe(false);
    expect(await dueAt(copyPath, `now() + interval '${COPY_WINDOW}'`)).toBe(true);
    expect(await versionOf(clipId)).toBe(1);
  });

  it("refuses a copy within its deadline once the cleanup claimed and forgot it", async () => {
    const { clipId, file, copyPath } = await begun();
    await db.query("delete from storage_gc where storage_path = $1", [copyPath]);
    expect(await confirmAt(clipId, file.id, copyPath)).toEqual({ status: "expired" });
    expect(await versionOf(clipId)).toBe(1);
  });

  it("refuses a key no confirmation began, which nothing would delete", async () => {
    const clipId = await createClip();
    const file = await pendingUpload(clipId);
    const unqueued = copyPathOf(file.storage_path, crypto.randomUUID());
    expect(await confirmAt(clipId, file.id, unqueued)).toEqual({ status: "expired" });
  });

  it("raises for a key that is no copy of the file, though one queued", async () => {
    const clipId = await createClip();
    const file = await pendingUpload(clipId);
    // The upload's own key is queued at registration; recorded, the cleanup would delete it.
    await expect(confirmAt(clipId, file.id, uploadPathOf(file.storage_path))).rejects.toMatchObject(
      { code: "22023" },
    );
    expect((await storedAt(file.id)).uploaded).toBe(false);
  });

  it("reports a file that is gone, or belongs to another clip", async () => {
    const { file, copyPath } = await begun();
    expect(await confirmAt(await createClip(), file.id, copyPath)).toEqual({ status: "gone" });
  });
});

describe("a file by the live file cases", () => {
  /** A clip with the case's one file, the database's clock stopped at the transaction's start. */
  async function clipWith({ uploaded, confirmByMs, expiresAtMs }: LiveFileCase) {
    const { now } = await one<{ now: Date }>("select now() as now");
    freezeDbClock(now);
    const clipId = await createClip();
    const file = await addFile(clipId, {
      uploaded,
      confirmBy: `now() + interval '${confirmByMs} milliseconds'`,
      expiresAt: expiresAtMs === null ? "null" : `now() + interval '${expiresAtMs} milliseconds'`,
    });
    return { clipId, file };
  }

  it.each(LIVE_FILE_CASES)("$when: live $live", async (c) => {
    const { file } = await clipWith(c);
    expect(
      await one(
        `select copypaste.clip_file_is_live(f.uploaded, f.confirm_by, f.expires_at) as live
         from clip_files f where id = $1`,
        [file.id],
      ),
    ).toEqual({ live: c.live });
  });

  it.each(LIVE_FILE_CASES)("$when: counts towards the limit, $live", async (c) => {
    const { clipId } = await clipWith(c);
    expect(await registerFile(clipId, { maxFiles: 1 })).toBe(c.live ? "full" : "ok");
  });

  it.each(LIVE_FILE_CASES)("$when: blocks an encryption change, $live", async (c) => {
    const { clipId } = await clipWith(c);
    const change = db.query(`update clips set ${IN_SLOTS}, key_id = 's' where id = $1`, [clipId]);
    if (c.live) await expect(change).rejects.toMatchObject({ hint: "filesBlockEncryption" });
    else await change;
  });

  it.each(LIVE_FILE_CASES.filter((c) => !c.uploaded))(
    "$when: confirmed, or refused as expired",
    async (c) => {
      const { clipId, file } = await clipWith(c);
      expect((await confirmUpload(clipId, file.id)).status).toBe(c.live ? "ok" : "expired");
    },
  );

  it.each(LIVE_FILE_CASES)("$when: loaded, or left out once expired", async (c) => {
    const { clipId, file } = await clipWith(c);
    const { files } = await one<{ files: { id: string }[] }>(
      "select copypaste.clip_files_of($1) as files",
      [clipId],
    );
    // A pending upload stays loaded past its deadline, for its confirm to be refused as expired.
    expect(files.map((f) => f.id)).toEqual(c.live || !c.uploaded ? [file.id] : []);
  });

  it.each(LIVE_FILE_CASES)("$when: kept by the cleanup, $live", async (c) => {
    const { file } = await clipWith(c);
    await db.query("select copypaste.reclaim_expired()");
    const kept = await one<{ n: number }>(
      "select count(*)::int as n from clip_files where id = $1",
      [file.id],
    );
    expect(kept.n).toBe(c.live ? 1 : 0);
  });
});

describe("register_clip_file_as_authorized by the upload cases", () => {
  const cases = UPLOAD_CASES.filter((c) => c.checkedBy === "database");
  const OUTCOME: Record<string, string> = {
    ok: "registered",
    full: "filesFull",
    storageFull: "storageFull",
    encryption: "fileEncryptionChanged",
  };

  it.each(cases)("answers $when: $outcome", async (c) => {
    const { clip, key, wrappedKey, outcome } = c;
    if (!clip) throw new Error("A case the database answers finds a clip");
    const clipId = clip.encrypted
      ? await createClipInSlots(undefined, SAVE_CASE.keyId)
      : await createClip();
    for (let i = 0; i < clip.files; i++) await addFile(clipId);
    if (clip.storageFull) {
      const held = await one<{ bytes: number }>(
        "select coalesce(sum(size), 0)::int as bytes from clip_files",
      );
      await addFile(await createClip(), { size: UPLOAD_LIMITS.storageBytes - held.bytes });
    }
    const registering = registerFile(clipId, {
      maxFiles: UPLOAD_LIMITS.files,
      maxStoredBytes: UPLOAD_LIMITS.storageBytes,
      keyId: keyIdOf({ key }, clip),
      wrappedKey: wrappedKey ? WRAPPED_KEY : null,
      // An address with nothing left of its day of uploads: any file is past it.
      ...(c.addressSpent ? { address: "203.0.113.7", addressBytes: 0 } : {}),
    });
    const answered = await registering.then(
      (result) => OUTCOME[result],
      (err: { hint?: string }) => err.hint,
    );
    expect(answered).toBe(outcome);
  });
});

describe("a file row deleted by any path", () => {
  it.each([
    ["its clip deleted outright", "delete from clips where id = $1"],
    ["the row deleted outright", "delete from clip_files where clip_id = $1"],
  ])("queues its object, %s", async (_case, statement) => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    await db.query(statement, [clipId]);
    expect(await dueAt(file.storage_path, "now()")).toBe(true);
  });

  it("keeps a later tombstone already queued", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    await db.query(
      "insert into storage_gc (storage_path, delete_after) values ($1, '2099-01-01T00:00:00Z')",
      [file.storage_path],
    );
    await db.query("delete from clip_files where id = $1", [file.id]);
    expect(await dueAt(file.storage_path, "'2099-01-01T00:00:00Z'")).toBe(true);
  });

  it("queues nothing for a pending upload, whose key names no object yet", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId, { uploaded: false });
    await db.query("delete from clip_files where id = $1", [file.id]);
    expect(await queued(file.storage_path)).toBeUndefined();
  });
});

describe("register_clip_file_as_authorized sent again", () => {
  const WINDOW_MS = 15 * 60_000;

  it.each(REGISTER_AGAIN_CASES)("when $when: $outcome", async ({ first, outcome }) => {
    const clipId = await createClip();
    const firstClipId = first.clip === "made before" ? await createClip() : clipId;
    const firstFile = await addFile(firstClipId, {
      uploaded: first.file === "uploaded",
      age: `${first.ageMs(WINDOW_MS)} milliseconds`,
    });
    if (first.file === "removed") {
      await db.query("delete from clip_files where id = $1", [firstFile.id]);
    }
    await db.query(
      `insert into clip_requests values ($1, $2, $5, null, $3::jsonb,
         now() + case when $4 then interval '1 hour' else interval '-1 second' end)`,
      [
        REQUEST_KEY,
        firstClipId,
        first.file === "none named" ? null : JSON.stringify({ file_id: firstFile.id }),
        first.recordKept,
        first.otherWrite ? "delete" : "register_file",
      ],
    );
    const copyFileId = crypto.randomUUID();
    const result = await registerFile(clipId, {
      fileId: copyFileId,
      key: REQUEST_KEY,
      maxFiles: 10,
      linkWindow: `${WINDOW_MS} milliseconds`,
    });
    const filesOfClip = await one<{ ids: string[] | null }>(
      "select array_agg(id::text order by created_at) as ids from clip_files where clip_id = $1",
      [clipId],
    );
    const stays = first.clip === "this" && first.file !== "removed";
    const before = stays ? [firstFile.id] : [];
    if (outcome === "replayed") {
      expect(result).toBe("replayed");
      expect(filesOfClip.ids).toEqual(before);
      expect(await keptRequest()).toMatchObject({
        clip_id: clipId,
        answer: { file_id: firstFile.id },
      });
    } else {
      expect(result).toBe("ok");
      expect(filesOfClip.ids).toEqual([...before, copyFileId]);
      expect(await keptRequest()).toMatchObject({
        clip_id: clipId,
        answer: { file_id: copyFileId },
        hours: IDEMPOTENCY_KEY_TTL_HOURS,
      });
    }
  });
});

describe("confirm_clip_file_as_authorized sent again", () => {
  it("answers a confirmed upload as it is, leaving the version", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId, { uploaded: false });
    const { copyPath } = await beginCopy(clipId, file.id);
    const confirm = () =>
      one<{ r: { status: string; version: number } }>(
        `select copypaste.confirm_clip_file_as_authorized($1, false, null, $2, $3, 10, ${FILE_DAYS})
           as r`,
        [clipId, file.id, copyPath],
      );
    const first = await confirm();
    expect(first.r).toMatchObject({ status: "ok", version: 2 });
    expect((await confirm()).r).toMatchObject({ status: "ok", version: 2 });
  });
});

/** A pending upload, as `addFile` adds it. */
type PendingFile = { id: string; storage_path: string };

describe("the writes made only under the key they were authorized under", () => {
  /**
   * Each write, made on `clipId`'s pending `file` as authorized under `keyId`: its status, "ok"
   * when it went through (a removal's of a pending file, a copy's begun, a confirmation of one).
   */
  const WRITES: Record<
    KeyedWrite,
    (clipId: string, file: PendingFile, keyId: string | null) => Promise<string>
  > = {
    delete: (clipId, _file, keyId) =>
      one<{ r: { status: string } }>(
        "select copypaste.delete_clip_as_authorized($1, false, $2, now()) as r",
        [clipId, keyId],
      ).then((row) => row.r.status),
    removeFile: (clipId, file, keyId) =>
      one<{ r: { status: string } }>(
        "select copypaste.remove_clip_file_as_authorized($1, false, $2, $3) as r",
        [clipId, keyId, file.id],
      ).then((row) => row.r.status),
    removePendingFile: (clipId, file, keyId) =>
      one<{ r: string }>(
        "select copypaste.remove_pending_clip_file_as_authorized($1, false, $2, $3) as r",
        [clipId, keyId, file.id],
      ).then((row) => row.r),
    beginFileCopy: (clipId, file, keyId) =>
      one<{ r: string }>(
        "select copypaste.begin_clip_file_copy_as_authorized($1, false, $2, $3, $4, $5) as r",
        [clipId, keyId, file.id, copyPathOf(file.storage_path, crypto.randomUUID()), COPY_WINDOW],
      ).then((row) => row.r),
    // Its copy begun under the clip's key, as the confirmation's own first step.
    confirmFile: async (clipId, file, keyId) => {
      const { copyPath } = await beginCopy(clipId, file.id);
      return one<{ r: { status: string } }>(
        `select copypaste.confirm_clip_file_as_authorized($1, false, $2, $3, $4, 5, ${FILE_DAYS})
             as r`,
        [clipId, keyId, file.id, copyPath],
      ).then((row) => row.r.status);
    },
  };

  /** The clip of a case, under "key-1" unless unencrypted. */
  const MADE = {
    plain: () => createClip(),
    encrypted: () => createClipInSlots(undefined, "key-1"),
  };
  const NAMED = { "clip's": "key-1", other: "key-0", none: null };

  it.each(KEYED_WRITES.flatMap((write) => AUTHORIZED_KEY_CASES.map((c) => ({ write, ...c }))))(
    "$write on $when: $outcome",
    async ({ write, clip, names, outcome }) => {
      const clipId = await MADE[clip]();
      const file = await addFile(clipId, { uploaded: false });
      const before = await one("select to_jsonb(c) as clip from clips c where id = $1", [clipId]);
      const files = await one("select count(*)::int as n from clip_files where clip_id = $1", [
        clipId,
      ]);
      const named = clip === "plain" && names === "clip's" ? null : NAMED[names];
      expect(await WRITES[write](clipId, file, named)).toBe(outcome);
      if (outcome !== "changed") return;
      // Refused before it wrote anything, for the caller to authorize again.
      expect(await one("select to_jsonb(c) as clip from clips c where id = $1", [clipId])).toEqual(
        before,
      );
      expect(
        await one("select count(*)::int as n from clip_files where clip_id = $1", [clipId]),
      ).toEqual(files);
    },
  );
});
