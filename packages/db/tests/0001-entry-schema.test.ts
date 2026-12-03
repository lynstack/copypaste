import {
  ENTRY_KEY_MAC_LENGTH,
  ENTRY_PUBLIC_KEY_LENGTH,
  MAX_STORED_ENTRY_BYTES,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import { describe, expect, it } from "vitest";
import { clipWithEntries } from "./entry-db.ts";
import { ENTRY_KEY_MAC, PLAIN_SECRET, SEALED_SECRET } from "./link-db.ts";
import {
  atCommit,
  createClip,
  createClipInSlots,
  db,
  ENTRY_KEY,
  one,
  PROOF_HASH,
  setupMigratedDb,
} from "./test-db.ts";

setupMigratedDb();

const constraintDef = async (name: string) =>
  (
    await one<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conname = $1",
      [name],
    )
  ).def;

describe("a clip's entry key pair", () => {
  it("is held to the stored lengths of a P-256 point and a wrapped key, as base64", async () => {
    expect(await constraintDef("clips_entry_public_key_check")).toContain(
      `char_length(entry_public_key) = ${ENTRY_PUBLIC_KEY_LENGTH}`,
    );
    expect(await constraintDef("clips_entry_private_key_check")).toContain(
      `char_length(entry_private_key) = ${WRAPPED_KEY_LENGTH}`,
    );
  });

  it.each([
    ["a public key alone", `entry_private_key = null`, /clips_entry_keys_together/],
    ["a private key alone", `entry_public_key = null`, /clips_entry_key_iff_encrypted/],
    ["no entry key pair", `entry_public_key = null, entry_private_key = null`, /_iff_encrypted/],
    [
      "a public key that isn't base64",
      `entry_public_key = '${"!".repeat(88)}'`,
      /_public_key_check/,
    ],
    [
      "a private key that isn't base64",
      `entry_private_key = '${"!".repeat(80)}'`,
      /_private_key_c/,
    ],
  ])("refuses %s", async (_name, change, constraint) => {
    const clipId = await createClipInSlots();
    await expect(db.query(`update clips set ${change} where id = $1`, [clipId])).rejects.toThrow(
      constraint,
    );
  });

  it("is refused on an unencrypted clip", async () => {
    const clipId = await createClip();
    await expect(
      db.query("update clips set entry_public_key = $2, entry_private_key = $3 where id = $1", [
        clipId,
        ENTRY_KEY.public_key,
        ENTRY_KEY.private_key,
      ]),
    ).rejects.toThrow(/clips_entry_key_iff_encrypted/);
  });
});

describe("a write-only link's code of the entry public key", () => {
  const insertLink = (clipId: string, kind: string, keyId: string | null, mac: string | null) =>
    db.query(
      `insert into clip_links (clip_id, link_id, kind, token_hash, secret, key_id, read_slot,
         entry_key_mac)
       values ($1, gen_random_uuid(), $2, $3, $4, $5, $6, $7)`,
      [
        clipId,
        kind,
        "a".repeat(64),
        keyId === null ? PLAIN_SECRET : SEALED_SECRET,
        keyId,
        kind === "read" && keyId !== null ? "A".repeat(WRAPPED_KEY_LENGTH) : null,
        mac,
      ],
    );

  it("is held to the stored length of an HMAC-SHA-256, as base64", async () => {
    expect(await constraintDef("clip_links_entry_key_mac_check")).toContain(
      `char_length(entry_key_mac) = ${ENTRY_KEY_MAC_LENGTH}`,
    );
  });

  it("is kept by a write-only link of an encrypted clip", async () => {
    const clipId = await createClipInSlots();
    await insertLink(clipId, "write", "key-1", ENTRY_KEY_MAC);
    const { held } = await one<{ held: number }>(
      "select count(*)::int as held from clip_links where entry_key_mac = $1",
      [ENTRY_KEY_MAC],
    );
    expect(held).toBe(1);
  });

  it("is required of a write-only link of an encrypted clip", async () => {
    const clipId = await createClipInSlots();
    await expect(insertLink(clipId, "write", "key-1", null)).rejects.toThrow(
      /clip_links_entry_key_mac_iff_encrypted_write/,
    );
  });

  it("is refused for a read-only link", async () => {
    const clipId = await createClipInSlots();
    await expect(insertLink(clipId, "read", "key-1", ENTRY_KEY_MAC)).rejects.toThrow(
      /clip_links_entry_key_mac_iff_encrypted_write/,
    );
  });

  it("is refused for an unencrypted clip's link", async () => {
    const clipId = await createClip();
    await expect(insertLink(clipId, "write", null, ENTRY_KEY_MAC)).rejects.toThrow(
      /clip_links_entry_key_mac_iff_encrypted_write/,
    );
  });
});

describe("clip_entries", () => {
  const insertEntry = (clipId: string, entry: string, keyId: string | null = null) =>
    db.query("insert into clip_entries (clip_id, key_id, entry) values ($1, $2, $3)", [
      clipId,
      keyId,
      entry,
    ]);

  it("holds an entry up to the largest one sealed, and none empty", async () => {
    expect(await constraintDef("clip_entries_size")).toContain(String(MAX_STORED_ENTRY_BYTES));
    const clipId = await createClip();
    await insertEntry(clipId, "a".repeat(MAX_STORED_ENTRY_BYTES));
    await expect(insertEntry(clipId, "a".repeat(MAX_STORED_ENTRY_BYTES + 1))).rejects.toThrow(
      /clip_entries_size/,
    );
  });

  it("refuses an empty entry", async () => {
    const clipId = await createClip();
    await expect(insertEntry(clipId, "")).rejects.toThrow(/clip_entries_size/);
  });

  it("refuses, at commit, an entry sealed to a key that isn't the clip's", async () => {
    const clipId = await createClipInSlots();
    await insertEntry(clipId, "sealed", "key-0");
    await expect(atCommit()).rejects.toThrow(/clip_entries_clip_id_key_id_fkey/);
  });

  it("refuses, at commit, a new key of the clip that leaves an entry sealed to the old one", async () => {
    const clipId = await createClipInSlots();
    await insertEntry(clipId, "sealed", "key-1");
    await db.query("delete from clip_key_slots where clip_id = $1", [clipId]);
    await db.query(
      `update clips set key_id = 'key-2', write_proof_hash = '${"f".repeat(64)}' where id = $1`,
      [clipId],
    );
    await expect(atCommit()).rejects.toThrow(/clip_entries_clip_id_key_id_fkey/);
    expect(PROOF_HASH).not.toBe("f".repeat(64));
  });

  it("lets an entry sent as written stay through a new key", async () => {
    const clipId = await createClip();
    const { entries } = await clipWithEntries(clipId, ["as written"]);
    await db.query(
      `update clips set encrypted = true, key_id = 'key-1', write_proof_hash = $2,
         entry_public_key = $3, entry_private_key = $4 where id = $1`,
      [clipId, PROOF_HASH, ENTRY_KEY.public_key, ENTRY_KEY.private_key],
    );
    await atCommit();
    expect(entries).toHaveLength(1);
  });
});
