import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  KDF_ITERATIONS,
  KEY_KINDS,
  MAX_STORED_TEXT_BYTES,
  MAX_FILE_NAME_LENGTH,
  MAX_MIME_LENGTH,
  MAX_SNAPSHOT_BYTES,
  MAX_STORED_CRDT_STATE_BYTES,
  MAX_STORED_FILE_BYTES,
} from "@copypaste/core/limits";
import { isRefusalCode } from "@copypaste/core/refusals";
import { SLUG_PATTERN } from "@copypaste/core/slug";
import { describe, expect, it } from "vitest";
import { db, one, createClip, addFile, setupMigratedDb, UNDER_PASSPHRASE } from "./test-db.ts";

setupMigratedDb();

/** The statement of the schema that makes the files bucket. */
const BUCKET_STATEMENT = (() => {
  const schema = readFileSync(
    join(import.meta.dirname, "..", "migrations", "0001_schema.sql"),
    "utf8",
  );
  const statement = /insert into storage\.buckets[\s\S]*?;/.exec(schema)?.[0];
  if (!statement) throw new Error("No bucket in the schema");
  return statement;
})();

// Each constraint mirrors a limit in shared/config: these fail when one changes without the other.
describe("constraints", () => {
  it("limit a file's name and type like the API does", async () => {
    const clipId = await createClip();
    const insert = (name: string, mime: string) =>
      db.query(
        "insert into clip_files (clip_id, storage_path, name, mime, size, confirm_by) values ($1, gen_random_uuid()::text, $2, $3, 1, now())",
        [clipId, name, mime],
      );
    await insert("é".repeat(MAX_FILE_NAME_LENGTH), "m".repeat(MAX_MIME_LENGTH));
    await expect(insert("", "text/plain")).rejects.toThrow(/clip_files_name_length/);
    await expect(insert("x".repeat(MAX_FILE_NAME_LENGTH + 1), "text/plain")).rejects.toThrow(
      /clip_files_name_length/,
    );
    await expect(insert("a", "m".repeat(MAX_MIME_LENGTH + 1))).rejects.toThrow(
      /clip_files_mime_length/,
    );
  });

  it.each([
    ["an encrypted clip without a salt", true, null],
    ["a plain clip with a salt", false, "s"],
  ])(
    "refuse %s: the salt alone says whether a clip is encrypted",
    async (_case, encrypted, salt) => {
      await expect(
        db.query(
          `insert into clips (slug, owner_token_hash, encrypted, salt, key_check, key_kind, kept_days)
           values ('x', 'h', $1, $2, case when $1 then 'check' end, case when $1 then 'link' end, 3)`,
          [encrypted, salt],
        ),
      ).rejects.toThrow(/clips_salt_iff_encrypted/);
    },
  );

  it.each([
    ["an encrypted clip without a key check", true, "s", null],
    ["a plain clip with a key check", false, null, "check"],
  ])(
    "refuse %s: a reader tries a passphrase on it before a reveal deletes the clip",
    async (_case, encrypted, salt, keyCheck) => {
      await expect(
        db.query(
          `insert into clips (slug, owner_token_hash, encrypted, salt, key_check, key_kind, kept_days)
           values ('x', 'h', $1, $2, $3, case when $1 then 'link' end, 3)`,
          [encrypted, salt, keyCheck],
        ),
      ).rejects.toThrow(/clips_key_check_iff_encrypted/);
    },
  );

  it.each([
    ["a version below 1", "version = 0", "clips_version_check"],
    ["a state folded past the version", "snapshot_version = 2", "clips_snapshot_version_check"],
    ["a negative fold", "snapshot_version = -1", "clips_snapshot_version_check"],
    ["a negative burn count", "burn_version = -1", "clips_burn_version_check"],
    ["a negative expiry count", "expiry_version = -1", "clips_expiry_version_check"],
  ])("refuse %s", async (_case, set, constraint) => {
    const clipId = await createClip();
    await expect(db.query(`update clips set ${set} where id = $1`, [clipId])).rejects.toThrow(
      new RegExp(constraint),
    );
  });

  it("refuse an update numbered below 1", async () => {
    const clipId = await createClip();
    await expect(
      db.query("insert into clip_updates (clip_id, seq, crdt_update) values ($1, 0, 'u')", [
        clipId,
      ]),
    ).rejects.toThrow(/clip_updates_seq_check/);
  });

  it("refuse two files at one storage path, whose object one removal would take from both", async () => {
    const clipId = await createClip();
    const file = await addFile(clipId);
    await expect(
      db.query(
        `insert into clip_files (clip_id, storage_path, name, mime, size, confirm_by)
         values ($1, $2, 'f', 'x', 1, now())`,
        [clipId, file.storage_path],
      ),
    ).rejects.toThrow(/clip_files_storage_path_key/);
  });

  it("cap file sizes at the file limit plus the encryption overhead", async () => {
    const clipId = await createClip();
    const insert = (size: number) =>
      db.query(
        `insert into clip_files (clip_id, storage_path, name, mime, size, confirm_by) values ($1, $2, 'f', 'x', $3, now())`,
        [clipId, `${clipId}/${size}`, size],
      );
    await insert(MAX_STORED_FILE_BYTES);
    await expect(insert(MAX_STORED_FILE_BYTES + 1)).rejects.toThrow(/clip_files_size/);
  });

  it("make a storage bucket that holds the largest encrypted file", async () => {
    const bucket = await one<{ file_size_limit: string }>(
      "select file_size_limit from storage.buckets where id = 'clip-files'",
    );
    expect(Number(bucket.file_size_limit)).toBe(MAX_STORED_FILE_BYTES);
  });

  it("give a bucket kept from before, as a reset keeps Storage, that limit too", async () => {
    await db.query("update storage.buckets set file_size_limit = 1 where id = 'clip-files'");
    await db.query(BUCKET_STATEMENT);
    const bucket = await one<{ file_size_limit: string }>(
      "select file_size_limit from storage.buckets where id = 'clip-files'",
    );
    expect(Number(bucket.file_size_limit)).toBe(MAX_STORED_FILE_BYTES);
  });

  it("hold the largest encrypted text the API accepts", async () => {
    const clipId = await createClip();
    await db.query("update clips set content = $2 where id = $1", [
      clipId,
      "x".repeat(MAX_STORED_TEXT_BYTES),
    ]);
    await expect(
      db.query("update clips set content = $2 where id = $1", [
        clipId,
        "x".repeat(MAX_STORED_TEXT_BYTES + 1),
      ]),
    ).rejects.toThrow(/clips_content_size/);
  });

  it("hold no CRDT state by default, and up to the largest one encrypted", async () => {
    const clipId = await createClip();
    const row = await one<{ crdt_state: string | null }>(
      "select crdt_state from clips where id = $1",
      [clipId],
    );
    expect(row.crdt_state).toBeNull();
    const setState = (length: number) =>
      db.query("update clips set crdt_state = $2 where id = $1", [clipId, "x".repeat(length)]);
    await setState(MAX_STORED_CRDT_STATE_BYTES);
    await expect(setState(MAX_STORED_CRDT_STATE_BYTES + 1)).rejects.toThrow(
      /clips_crdt_state_size/,
    );
  });

  it("hold the snapshot of a state up to the size a client sends", async () => {
    const clipId = await createClip();
    const setSnapshot = (length: number) =>
      db.query("update clips set crdt_snapshot = $2 where id = $1", [clipId, "x".repeat(length)]);
    await setSnapshot(MAX_SNAPSHOT_BYTES);
    await expect(setSnapshot(MAX_SNAPSHOT_BYTES + 1)).rejects.toThrow(/clips_crdt_snapshot_size/);
  });

  // The app and the schema take the same names: SLUG_PATTERN, no name reserved.
  it.each([
    "a",
    "my-clip",
    "0-9",
    "x".repeat(64),
    "x".repeat(65),
    "-a",
    "a-",
    "A",
    "a_b",
    "a.b",
    "api",
  ])("accept the clip name %j exactly when it matches the app's pattern", async (slug) => {
    const insert = db.query(
      "insert into clips (slug, owner_token_hash, expires_at, kept_days) values ($1, 'h', null, 3)",
      [slug],
    );
    if (SLUG_PATTERN.test(slug)) await insert;
    else await expect(insert).rejects.toThrow(/clips_slug_check/);
  });
});

describe("key_kind and kdf_iterations", () => {
  const PASSPHRASE = `key_kind = 'passphrase', kdf_iterations = ${KDF_ITERATIONS}`;
  const encrypt = (keyColumns: string) => async () => {
    const clipId = await createClip();
    await db.query(
      `update clips set encrypted = true, salt = 's', key_check = 'check', ${keyColumns}
       where id = $1`,
      [clipId],
    );
    return one<{ key_kind: string; kdf_iterations: number | null }>(
      "select key_kind, kdf_iterations from clips where id = $1",
      [clipId],
    );
  };

  it("are null for a plain clip", async () => {
    const clipId = await createClip();
    expect(await one("select key_kind, kdf_iterations from clips where id = $1", [clipId])).toEqual(
      { key_kind: null, kdf_iterations: null },
    );
  });

  it.each([
    ["a passphrase's key, with the current count", PASSPHRASE, "passphrase", KDF_ITERATIONS],
    ["a link's key, with no count", "key_kind = 'link', kdf_iterations = null", "link", null],
  ])("hold %s", async (_case, keyColumns, kind, iterations) => {
    expect(await encrypt(keyColumns)()).toEqual({ key_kind: kind, kdf_iterations: iterations });
  });

  it.each([
    ["an encrypted clip with no kind", "key_kind = null, kdf_iterations = null", "key_kind_iff"],
    ["a kind not in KEY_KINDS", "key_kind = 'pin', kdf_iterations = null", "key_kind_check"],
    ["a passphrase with no count", "key_kind = 'passphrase'", "kdf_iterations_iff_passphrase"],
    [
      "a link with a count",
      `key_kind = 'link', kdf_iterations = ${KDF_ITERATIONS}`,
      "kdf_iterations_iff_passphrase",
    ],
    ["another count", "key_kind = 'passphrase', kdf_iterations = 1000", "kdf_iterations_check"],
  ])("refuse %s", async (_case, keyColumns, constraint) => {
    await expect(encrypt(keyColumns)()).rejects.toThrow(new RegExp(`clips_${constraint}`));
  });

  it.each([
    ["a kind", "key_kind = 'link'", "key_kind_iff_encrypted"],
    ["a count", `kdf_iterations = ${KDF_ITERATIONS}`, "kdf_iterations_iff_passphrase"],
  ])("refuse a plain clip with %s", async (_case, set, constraint) => {
    const clipId = await createClip();
    await expect(db.query(`update clips set ${set} where id = $1`, [clipId])).rejects.toThrow(
      new RegExp(`clips_${constraint}`),
    );
  });

  it("allow exactly KEY_KINDS", async () => {
    const { def } = await one<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'clips_key_kind_check'`,
    );
    expect([...def.matchAll(/'(\w+)'/g)].map(([, kind]) => kind)).toEqual([...KEY_KINDS]);
  });

  it.each([
    ["the kind", "key_kind = 'link', kdf_iterations = null"],
    ["the count", "kdf_iterations = 1000"],
  ])("can't change while the clip has files, like the salt: %s", async (_case, set) => {
    const clipId = await createClip();
    await db.query(`update clips set ${UNDER_PASSPHRASE}, salt = 's' where id = $1`, [clipId]);
    await addFile(clipId);
    await expect(db.query(`update clips set ${set} where id = $1`, [clipId])).rejects.toMatchObject(
      { code: "PT409", hint: "filesBlockEncryption" },
    );
  });
});

describe("changing encryption", () => {
  const change = (clipId: string, encrypted: boolean, salt: string | null) =>
    db.query(
      `update clips set encrypted = $2, salt = $3, key_check = case when $2 then 'check' end,
         key_kind = case when $2 then 'passphrase' end,
         kdf_iterations = case when $2 then ${KDF_ITERATIONS} end
       where id = $1`,
      [clipId, encrypted, salt],
    );

  it("is refused while the clip has files, pending ones included", async () => {
    const clipId = await createClip();
    await addFile(clipId, { uploaded: false });
    await expect(change(clipId, true, "salt-1")).rejects.toMatchObject({
      code: "PT409",
      hint: "filesBlockEncryption",
    });
    expect(isRefusalCode("filesBlockEncryption")).toBe(true);
  });

  it("is refused when only the salt changes, which would strand the files' key", async () => {
    const clipId = await createClip();
    await change(clipId, true, "salt-1");
    await addFile(clipId);
    await expect(change(clipId, true, "salt-2")).rejects.toMatchObject({ code: "PT409" });
  });

  it("is allowed without files, and other updates still work with them", async () => {
    const clipId = await createClip();
    await change(clipId, true, "salt-1");
    await addFile(clipId);
    await db.query(
      `update clips set content = 'x', ${UNDER_PASSPHRASE}, salt = 'salt-1' where id = $1`,
      [clipId],
    );
    expect(await one("select content, key_check, salt from clips where id = $1", [clipId])).toEqual(
      { content: "x", key_check: "check", salt: "salt-1" },
    );
  });
});

describe("setting versions", () => {
  it("start at 0, for the API to count each change of the setting", async () => {
    const clipId = await createClip();
    expect(
      await one("select burn_version, expiry_version from clips where id = $1", [clipId]),
    ).toEqual({ burn_version: 0, expiry_version: 0 });
  });
});
