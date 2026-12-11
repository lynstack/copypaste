import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import { addKeySlotAsAuthorized, rekeyClipAsAuthorized } from "./clip-key-writes.ts";
import type { NewKeySlot } from "./clip-writes.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

const clip = { id: "c1", burn_after_read: true, key_id: "k1" };
const KEY = "66666666-6666-4666-8666-666666666666";
const slot: NewKeySlot = {
  slot_id: "77777777-7777-4777-8777-777777777777",
  kind: "link",
  salt: "salt",
  kdf_iterations: null,
  wrapped_root: "root",
  sealed_secret: "secret",
};

describe("addKeySlotAsAuthorized", () => {
  it("adds the slot over the clip as authorized, under the key named, keeping the request's key", async () => {
    fake.answer = { data: { status: "ok", clip: { id: "c1", version: 2 } }, error: null };
    expect(await addKeySlotAsAuthorized(fakeDb, clip, "key-1", slot, KEY)).toEqual({
      status: "ok",
      clip: { id: "c1", version: 2 },
    });
    expect(fake.rpcCalls).toEqual([
      [
        "add_key_slot_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_expect_key_id: "key-1",
          p_slot: slot,
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("names no key for a request that named none, and answers a refusal's status", async () => {
    fake.answer = { data: { status: "full" }, error: null };
    expect(await addKeySlotAsAuthorized(fakeDb, clip, "key-1", slot, null)).toEqual({
      status: "full",
    });
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });
});

describe("rekeyClipAsAuthorized", () => {
  const text = { content: "sealed", crdt_state: null, crdt_snapshot: null, last_save_id: null };
  const key = {
    keyId: "key-2",
    writeProofHash: "proof",
    slots: [slot],
    fileKeys: { f1: "wrapped" },
    entryKey: { public_key: "public", private_key: "wrapped-private" },
  };

  const PLAIN = { keyId: null, slotIds: [] };
  const LINK = {
    link_id: "l1",
    kind: "read" as const,
    token_hash: "hash",
    secret: "sealed",
    read_slot: "slot",
    entry_key_mac: null,
  };

  it("sends the new key, its slots and file keys over the clip's version, key and slots", async () => {
    fake.answer = { data: { status: "ok", clip: { id: "c1", version: 5 } }, error: null };
    const answer = await rekeyClipAsAuthorized(
      fakeDb,
      { ...clip, version: 4 },
      { keyId: "key-1", slotIds: ["s1"] },
      text,
      key,
      [LINK],
      KEY,
      null,
    );
    expect(answer).toEqual({ status: "ok", clip: { id: "c1", version: 5 } });
    expect(fake.rpcCalls).toEqual([
      [
        "rekey_clip_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_version: 4,
          p_expect_key_id: "key-1",
          p_expect_slot_ids: ["s1"],
          p_change: text,
          p_new_key_id: "key-2",
          p_write_proof_hash: "proof",
          p_key_slots: [slot],
          p_file_keys: { f1: "wrapped" },
          p_links: [LINK],
          p_entry_key: { public_key: "public", private_key: "wrapped-private" },
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("sends no key, slots nor file keys to turn encryption off, and no request key", async () => {
    fake.answer = { data: { status: "stale" }, error: null };
    const answer = await rekeyClipAsAuthorized(
      fakeDb,
      { ...clip, version: 4 },
      { keyId: "key-1", slotIds: [] },
      text,
      null,
      [],
      null,
      null,
    );
    expect(answer).toEqual({ status: "stale" });
    expect(defined(fake.rpcCalls[0])[1]).toMatchObject({
      p_new_key_id: null,
      p_write_proof_hash: null,
      p_key_slots: null,
      p_file_keys: null,
    });
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_entry_key");
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("answers the trigger's refusal with its code", async () => {
    fake.answer = conflict("PT409", "Remove files first", "filesBlockEncryption");
    expect(
      await rekeyClipAsAuthorized(
        fakeDb,
        { ...clip, version: 4 },
        PLAIN,
        text,
        key,
        [],
        null,
        null,
      ),
    ).toEqual({ status: "refused", reason: "Remove files first", code: "filesBlockEncryption" });
  });

  it("throws any other error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(
      rekeyClipAsAuthorized(fakeDb, { ...clip, version: 4 }, PLAIN, text, key, [], null, null),
    ).rejects.toMatchObject({ message: "boom" });
  });
});
