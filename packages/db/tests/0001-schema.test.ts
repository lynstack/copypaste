import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LINK_KINDS, READING_LINK_KINDS } from "@copypaste/core/access";
import { LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import {
  KDF_ITERATIONS,
  KEY_KINDS,
  SEALED_LINK_SECRET_LENGTH,
  WRAPPED_KEY_LENGTH,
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
import {
  db,
  one,
  createClip,
  addFile,
  atCommit,
  createClipInSlots,
  keySlot,
  setupMigratedDb,
  ENTRY_KEY,
  IN_SLOTS,
  keyedWhen,
  PROOF_HASH,
  WRAPPED_KEY,
} from "./test-db.ts";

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
    ["an encrypted clip without a key id", true, null],
    ["a plain clip with a key id", false, "s"],
  ])(
    "refuse %s: the key id alone says whether a clip is encrypted",
    async (_case, encrypted, keyId) => {
      await expect(
        db.query(
          `insert into clips (slug, owner_token_hash, encrypted, key_id, write_proof_hash, kept_days,
             entry_public_key, entry_private_key)
           values ('x', 'h', $1, $2, case when $1 then '${PROOF_HASH}' end, 3,
             case when $1 then $3 end, case when $1 then $4 end)`,
          [encrypted, keyId, ENTRY_KEY.public_key, ENTRY_KEY.private_key],
        ),
      ).rejects.toThrow(/clips_key_id_iff_encrypted/);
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

describe("changing encryption", () => {
  const change = (clipId: string, encrypted: boolean, keyId: string | null) =>
    db.query(`update clips set encrypted = $2, key_id = $3, ${keyedWhen("$2")} where id = $1`, [
      clipId,
      encrypted,
      keyId,
    ]);

  it.each([
    ["on", false],
    ["off", true],
  ])("is refused while the clip has files, pending ones included: %s", async (_, from) => {
    const clipId = await createClip();
    if (from) await change(clipId, true, "keyid-1");
    await addFile(clipId, { uploaded: false });
    await expect(change(clipId, !from, from ? null : "keyid-1")).rejects.toMatchObject({
      code: "PT409",
      hint: "filesBlockEncryption",
    });
    expect(isRefusalCode("filesBlockEncryption")).toBe(true);
  });

  it("is allowed without files, and other updates still work with them", async () => {
    const clipId = await createClip();
    await change(clipId, true, "keyid-1");
    await addFile(clipId);
    await db.query("update clips set content = 'x' where id = $1", [clipId]);
    expect(
      await one("select content, encrypted, key_id from clips where id = $1", [clipId]),
    ).toEqual({ content: "x", encrypted: true, key_id: "keyid-1" });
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

describe("write_proof_hash", () => {
  const encrypt = (clipId: string, set: string) =>
    db.query(
      `update clips set encrypted = true, key_id = 'k', entry_public_key = $2,
         entry_private_key = $3, ${set} where id = $1`,
      [clipId, ENTRY_KEY.public_key, ENTRY_KEY.private_key],
    );

  it("is had by an encrypted clip, the hash of its key's write proof", async () => {
    const clipId = await createClip();
    await encrypt(clipId, `write_proof_hash = '${PROOF_HASH}'`);
    expect(await one("select write_proof_hash from clips where id = $1", [clipId])).toEqual({
      write_proof_hash: PROOF_HASH,
    });
  });

  it.each([
    ["a hash in upper case", `write_proof_hash = '${PROOF_HASH.toUpperCase()}'`, "hash_check"],
    ["a hash cut short", `write_proof_hash = '${PROOF_HASH.slice(1)}'`, "hash_check"],
    ["none", "write_proof_hash = null", "iff_encrypted"],
  ])("refuses an encrypted clip with %s", async (_case, set, constraint) => {
    const clipId = await createClip();
    await expect(encrypt(clipId, set)).rejects.toThrow(
      new RegExp(`clips_write_proof_${constraint}`),
    );
  });

  it("is had only by an encrypted clip", async () => {
    await expect(
      db.query(
        `insert into clips (slug, owner_token_hash, expires_at, write_proof_hash)
         values ('plain-proof', 'hash', now() + interval '1 day', '${PROOF_HASH}')`,
      ),
    ).rejects.toThrow(/clips_write_proof_iff_encrypted/);
  });
});

const MAC = `${"M".repeat(43)}=`;

describe("clip_key_slots", () => {
  /** Inserts a slot of the clip `clipId`, its columns `slot`'s, under the key `keyId`. */
  const insertSlot = (clipId: string, slot: Record<string, unknown>, keyId = "key-1") =>
    db.query(
      `insert into clip_key_slots
         (clip_id, key_id, slot_id, kind, salt, kdf_iterations, wrapped_root, sealed_secret)
       select $1, $2, s.slot_id, s.kind, s.salt, s.kdf_iterations, s.wrapped_root, s.sealed_secret
       from jsonb_populate_record(null::clip_key_slots, $3::jsonb) s`,
      [clipId, keyId, JSON.stringify(slot)],
    );
  /** An encrypted clip under "key-1", with none yet. */
  const withNoSlot = async () => {
    const clipId = await createClip();
    await db.query(`update clips set ${IN_SLOTS}, key_id = 'key-1' where id = $1`, [clipId]);
    return clipId;
  };
  const slotCount = (clipId: string) =>
    one<{ n: number }>("select count(*)::int as n from clip_key_slots where clip_id = $1", [
      clipId,
    ]).then((r) => r.n);

  it("holds a passphrase slot and link slots of the stored shapes", async () => {
    const clipId = await withNoSlot();
    await insertSlot(clipId, keySlot("passphrase"));
    await insertSlot(clipId, keySlot("link"));
    await insertSlot(clipId, keySlot("link"));
    await atCommit();
    expect(await slotCount(clipId)).toBe(3);
  });

  const LINK = keySlot("link");
  it.each([
    ["a kind not in KEY_KINDS", { kind: "pin" }, "kind_check"],
    ["a salt of other than 16 bytes", { salt: "A".repeat(24) }, "salt_check"],
    ["a salt outside base64", { salt: `${"*".repeat(22)}==` }, "salt_check"],
    ["a wrapped root secret one block long", { wrapped_root: "A".repeat(84) }, "wrapped_root"],
    ["a wrapped root secret one block short", { wrapped_root: "A".repeat(76) }, "wrapped_root"],
    ["a wrapped root secret outside base64", { wrapped_root: "*".repeat(80) }, "wrapped_root"],
    ["a sealed secret one block long", { sealed_secret: "A".repeat(72) }, "sealed_secret_check"],
    ["a sealed secret outside base64", { sealed_secret: "*".repeat(68) }, "sealed_secret_check"],
    ["a link with no sealed secret", { sealed_secret: null }, "sealed_secret_iff_link"],
    ["a link with a count", { kdf_iterations: KDF_ITERATIONS }, "kdf_iterations_iff"],
    [
      "a passphrase with a sealed secret",
      { ...keySlot("passphrase"), sealed_secret: LINK.sealed_secret },
      "sealed_secret_iff_link",
    ],
    [
      "a passphrase with no count",
      { kind: "passphrase", sealed_secret: null },
      "kdf_iterations_iff",
    ],
    [
      "a passphrase with another count",
      { ...keySlot("passphrase"), kdf_iterations: 1000 },
      "kdf_iterations_check",
    ],
  ])("refuses %s", async (_case, change, constraint) => {
    const clipId = await withNoSlot();
    await expect(insertSlot(clipId, { ...LINK, ...change })).rejects.toThrow(
      new RegExp(`clip_key_slots_[a-z_]*${constraint}`),
    );
  });

  it("holds the stored lengths of a wrapped root secret and a sealed link secret", async () => {
    const constraint = (name: string) =>
      one<{ def: string }>(
        "select pg_get_constraintdef(oid) as def from pg_constraint where conname = $1",
        [name],
      ).then((r) => r.def);
    expect(await constraint("clip_key_slots_wrapped_root_check")).toContain(
      `char_length(wrapped_root) = ${WRAPPED_KEY_LENGTH}`,
    );
    expect(await constraint("clip_key_slots_sealed_secret_check")).toContain(
      `char_length(sealed_secret) = ${SEALED_LINK_SECRET_LENGTH}`,
    );
    expect(await constraint("clip_files_wrapped_key_check")).toContain(
      `char_length(wrapped_key) = ${WRAPPED_KEY_LENGTH}`,
    );
  });

  it.each([
    ["a read-only link of an encrypted clip without its read slot", "read", "key-1", null],
    ["a write-only link with one", "write", "key-1", WRAPPED_KEY],
    ["a read-only link of an unencrypted clip with one", "read", null, WRAPPED_KEY],
  ])("refuse %s", async (_, kind, keyId, readSlot) => {
    const clipId = keyId === null ? await createClip() : await createClipInSlots();
    const secret = keyId === null ? "AbC_-9xyzXYZ0123456789" : "B".repeat(66) + "==";
    await expect(
      db.query(
        `insert into clip_links (clip_id, link_id, kind, token_hash, secret, key_id, read_slot,
           entry_key_mac)
         values ($1, gen_random_uuid(), $2, $3, $4, $5, $6, $7)`,
        // A write-only link of an encrypted clip has its code, so its read slot alone is refused.
        [clipId, kind, "a".repeat(64), secret, keyId, readSlot, kind === "write" ? MAC : null],
      ),
    ).rejects.toThrow(/clip_links_read_slot_iff_encrypted_read/);
  });

  it("holds a read slot to WRAPPED_KEY_LENGTH of base64", async () => {
    const { def } = await one<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conname = $1",
      ["clip_links_read_slot_check"],
    );
    expect(def).toContain(`char_length(read_slot) = ${WRAPPED_KEY_LENGTH}`);
  });

  it("holds a link's secret to LINK_SECRET_PATTERN as written, and its sealed length", async () => {
    const { def } = await one<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conname = $1",
      ["clip_links_secret_check"],
    );
    expect(def).toContain(`char_length(secret) = ${SEALED_LINK_SECRET_LENGTH}`);
    // The pattern as SQL spells it: base64url, LINK_SECRET_PATTERN's length.
    expect(LINK_SECRET_PATTERN.source).toBe("^[\\w-]{22}$");
    expect(def).toContain("'^[A-Za-z0-9_-]{22}$'");
  });

  it("allow exactly LINK_KINDS of link", async () => {
    const { def } = await one<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'clip_links_kind_check'`,
    );
    expect([...def.matchAll(/'(\w+)'/g)].map(([, kind]) => kind)).toEqual([...LINK_KINDS]);
  });

  it("hold a read slot on an encrypted clip for exactly READING_LINK_KINDS of link", async () => {
    const { def } = await one<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'clip_links_read_slot_iff_encrypted_read'`,
    );
    expect([...def.matchAll(/'(\w+)'/g)].map(([, kind]) => kind)).toEqual([...READING_LINK_KINDS]);
  });

  it("allow exactly KEY_KINDS", async () => {
    const { def } = await one<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'clip_key_slots_kind_check'`,
    );
    expect([...def.matchAll(/'(\w+)'/g)].map(([, kind]) => kind)).toEqual([...KEY_KINDS]);
  });

  it("refuse a second passphrase slot of a clip, beside any number of links", async () => {
    const clipId = await createClipInSlots();
    await insertSlot(clipId, keySlot("link"));
    await expect(insertSlot(clipId, keySlot("passphrase"))).rejects.toThrow(
      /clip_key_slots_one_passphrase_idx/,
    );
    expect(await slotCount(clipId)).toBe(2);
  });

  it("refuse, at commit, a slot under a key that isn't the clip's", async () => {
    const clipId = await withNoSlot();
    await insertSlot(clipId, keySlot("link"), "key-2");
    await expect(atCommit()).rejects.toMatchObject({
      code: "23503",
      constraint: "clip_key_slots_clip_id_key_id_fkey",
    });
  });

  it("refuse, at commit, a new key of the clip that leaves its slots on the old one", async () => {
    const clipId = await createClipInSlots();
    await db.query("update clips set key_id = 'key-2' where id = $1", [clipId]);
    await expect(atCommit()).rejects.toMatchObject({
      code: "23503",
      constraint: "clip_key_slots_clip_id_key_id_fkey",
    });
  });

  it("let a new key commit once its slots replace the old ones in the same transaction", async () => {
    const clipId = await createClipInSlots();
    await db.query("delete from clip_key_slots where clip_id = $1", [clipId]);
    await db.query("update clips set key_id = 'key-2' where id = $1", [clipId]);
    await insertSlot(clipId, keySlot("link"), "key-2");
    await atCommit();
    expect(await slotCount(clipId)).toBe(1);
  });

  it("go with their clip, as its files do", async () => {
    const clipId = await createClipInSlots([keySlot("passphrase"), keySlot("link")]);
    await addFile(clipId);
    await db.query("delete from clips where id = $1", [clipId]);
    await atCommit();
    expect(await slotCount(clipId)).toBe(0);
    expect(
      await one("select count(*)::int as n from clip_files where clip_id = $1", [clipId]),
    ).toEqual({ n: 0 });
  });
});

describe("a file's key", () => {
  /** Sets the key id and wrapped key of a new file of the clip, its columns as `set` gives them. */
  const keyFile = async (clipId: string, set: string) => {
    const file = await addFile(clipId);
    await db.query(`update clip_files set ${set} where id = $1`, [file.id]);
    return file;
  };

  it("is held wrapped under the clip's key, beside that key's id", async () => {
    const clipId = await createClipInSlots();
    const file = await keyFile(clipId, `key_id = 'key-1', wrapped_key = '${WRAPPED_KEY}'`);
    await atCommit();
    expect(
      await one("select key_id, wrapped_key from clip_files where id = $1", [file.id]),
    ).toEqual({ key_id: "key-1", wrapped_key: WRAPPED_KEY });
  });

  it.each([
    ["a key id with no wrapped key", "key_id = 'key-1'", "wrapped_key_iff_key_id"],
    ["a wrapped key with no key id", `wrapped_key = '${WRAPPED_KEY}'`, "wrapped_key_iff_key_id"],
    [
      "a wrapped key one block short",
      `key_id = 'key-1', wrapped_key = '${"A".repeat(76)}'`,
      "wrapped_key_check",
    ],
    [
      "a wrapped key outside base64",
      `key_id = 'key-1', wrapped_key = '${"*".repeat(80)}'`,
      "wrapped_key_check",
    ],
  ])("refuses %s", async (_case, set, constraint) => {
    const clipId = await createClipInSlots();
    await expect(keyFile(clipId, set)).rejects.toThrow(new RegExp(`clip_files_${constraint}`));
  });

  it("is refused, at commit, under a key that isn't the clip's", async () => {
    const clipId = await createClipInSlots();
    await keyFile(clipId, `key_id = 'key-2', wrapped_key = '${WRAPPED_KEY}'`);
    await expect(atCommit()).rejects.toMatchObject({
      code: "23503",
      constraint: "clip_files_clip_id_key_id_fkey",
    });
  });

  it("strands a new key of the clip that leaves it on the old one, live or not, at commit", async () => {
    const clipId = await createClipInSlots();
    const file = await keyFile(clipId, `key_id = 'key-1', wrapped_key = '${WRAPPED_KEY}'`);
    await db.query("update clip_files set expires_at = now() - interval '1 second' where id = $1", [
      file.id,
    ]);
    await db.query("delete from clip_key_slots where clip_id = $1", [clipId]);
    await db.query("update clips set key_id = 'key-2' where id = $1", [clipId]);
    await expect(atCommit()).rejects.toMatchObject({
      code: "23503",
      constraint: "clip_files_clip_id_key_id_fkey",
    });
  });
});
