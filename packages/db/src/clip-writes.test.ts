import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  burnOnReveal,
  deleteClipAsAuthorized,
  deleteExpiredClip,
  createClip,
  updateClipAtVersion,
  updateClipWithinBudget,
  type NewKeySlot,
} from "./clip-writes.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

describe("createClip", () => {
  const clip = {
    slug: "my-clip",
    content: "",
    crdt_state: null,
    crdt_snapshot: null,
    last_save_id: null,
    encrypted: false,
    key_id: null,
    write_proof_hash: null,
    key_slots: null,
    entry_key: null,
    burn_after_read: false,
    owner_token_hash: "h",
    expires_at: null,
    kept_days: 3,
  } as const;
  const KEY = "66666666-6666-4666-8666-666666666666";
  const ROOM = { maxDatabaseBytes: 9_000, budget: null };

  it("sends days to keep it only with no expiry, a fixed one keeping none", async () => {
    fake.answer = { data: { id: "c1", ...clip }, error: null };
    const fixed = { ...clip, expires_at: "2026-01-01T00:15:00.000Z", kept_days: undefined };
    await createClip(fakeDb, fixed, null, ROOM);
    expect(fake.rpcCalls[0]?.[1]).not.toHaveProperty("p_kept_days");
    expect(fake.rpcCalls[0]?.[1]).toMatchObject({ p_expires_at: fixed.expires_at });
  });

  it("returns the clip it created, keeping the request's key with it", async () => {
    fake.answer = { data: { id: "c1", ...clip }, error: null };
    expect(await createClip(fakeDb, clip, KEY, ROOM)).toMatchObject({
      status: "ok",
      clip: { id: "c1" },
    });
    expect(fake.rpcCalls[0]).toEqual([
      "create_clip",
      {
        p_slug: "my-clip",
        p_content: "",
        p_crdt_state: null,
        p_crdt_snapshot: null,
        p_last_save_id: null,
        p_encrypted: false,
        p_key_id: null,
        p_write_proof_hash: null,
        p_key_slots: null,
        p_burn_after_read: false,
        p_owner_token_hash: "h",
        p_expires_at: null,
        p_kept_days: 3,
        p_idempotency_key: KEY,
        p_max_database_bytes: 9_000,
      },
    ]);
  });

  it("sends an encrypted clip with its write proof's hash and its slots", async () => {
    const slot: NewKeySlot = {
      slot_id: "77777777-7777-4777-8777-777777777777",
      kind: "link",
      salt: "salt",
      kdf_iterations: null,
      wrapped_root: "root",
      sealed_secret: "secret",
    };
    const inSlots = { ...clip, encrypted: true, key_id: "keyid", write_proof_hash: "proof" };
    fake.answer = { data: { id: "c1" }, error: null };
    const entryKey = { public_key: "public", private_key: "wrapped-private" };
    await createClip(fakeDb, { ...inSlots, key_slots: [slot], entry_key: entryKey }, null, ROOM);
    expect(fake.rpcCalls[0]?.[1]).toMatchObject({
      p_encrypted: true,
      p_key_id: "keyid",
      p_write_proof_hash: "proof",
      p_key_slots: [slot],
      p_entry_key: entryKey,
    });
  });

  it("names no key for a request that named none", async () => {
    await createClip(fakeDb, clip, null, ROOM);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("names no size for a site that sets no limit on its database", async () => {
    await createClip(fakeDb, clip, null, { maxDatabaseBytes: null, budget: null });
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_max_database_bytes");
  });

  it("says the name is taken when another request took it first", async () => {
    expect(await createClip(fakeDb, clip, null, ROOM)).toEqual({ status: "taken" });
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(createClip(fakeDb, clip, null, ROOM)).rejects.toMatchObject({ message: "boom" });
  });
});

describe("updateClipAtVersion", () => {
  it("writes only over the version it was given, keeping the request's key", async () => {
    fake.answer = { data: { id: "c1", version: 5 }, error: null };
    const KEY = "66666666-6666-4666-8666-666666666666";
    const result = await updateClipAtVersion(
      fakeDb,
      { id: "c1", version: 4 },
      { expiry_version: 1 },
      { key: KEY, kind: "change_expiry" },
    );
    expect(result).toEqual({ status: "ok", clip: { id: "c1", version: 5 } });
    expect(fake.rpcCalls[0]).toEqual([
      "update_clip_at_version",
      {
        p_clip_id: "c1",
        p_version: 4,
        p_change: { expiry_version: 1 },
        p_idempotency_key: KEY,
        p_kind: "change_expiry",
      },
    ]);
  });

  it("says the clip moved on when no row matched", async () => {
    expect(await updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null)).toEqual({
      status: "notAtVersion",
    });
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("names no address: what it changes stores no text", async () => {
    await updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_address");
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(
      updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null),
    ).rejects.toMatchObject({
      message: "boom",
    });
  });

  it("throws the database's refusal too, as none is its own", async () => {
    fake.answer = conflict("PT409", "refused", "addressBudgetSpent");
    await expect(
      updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null),
    ).rejects.toMatchObject({ hint: "addressBudgetSpent" });
  });
});

describe("updateClipWithinBudget", () => {
  const KEY = "66666666-6666-4666-8666-666666666666";

  it("writes text only over the version it was given, keeping the request's key", async () => {
    fake.answer = { data: { id: "c1", version: 5 }, error: null };
    const result = await updateClipWithinBudget(
      fakeDb,
      { id: "c1", version: 4 },
      { content: "new" },
      { key: KEY, kind: "save" },
      null,
    );
    expect(result).toEqual({ status: "ok", clip: { id: "c1", version: 5 } });
    expect(fake.rpcCalls[0]).toEqual([
      "update_clip_at_version",
      {
        p_clip_id: "c1",
        p_version: 4,
        p_change: { content: "new" },
        p_idempotency_key: KEY,
        p_kind: "save",
      },
    ]);
  });

  it("says the clip moved on when no row matched", async () => {
    const clip = { id: "c1", version: 4 };
    expect(await updateClipWithinBudget(fakeDb, clip, { content: "new" }, null, null)).toEqual({
      status: "notAtVersion",
    });
  });

  it("throws any error but a refusal", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(
      updateClipWithinBudget(fakeDb, { id: "c1", version: 4 }, {}, null, null),
    ).rejects.toMatchObject({ message: "boom" });
  });
});

describe("deleteExpiredClip", () => {
  it.each([
    { data: true, deleted: true },
    { data: false, deleted: false },
    { data: null, deleted: false },
  ])("answers $deleted when the database answers $data", async ({ data, deleted }) => {
    fake.answer = { data, error: null };
    expect(await deleteExpiredClip(fakeDb, "c1")).toBe(deleted);
    expect(fake.rpcCalls).toEqual([["delete_expired_clip", { p_clip_id: "c1" }]]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(deleteExpiredClip(fakeDb, "c1")).rejects.toMatchObject({ message: "boom" });
  });
});

describe("burnOnReveal", () => {
  const KEY = "66666666-6666-4666-8666-666666666666";

  it("burns the clip under the key it was checked against, keeping the request's key", async () => {
    fake.answer = { data: { id: "c1" }, error: null };
    expect(await burnOnReveal(fakeDb, "c1", "keyid", new Date(0), KEY, null)).toEqual({
      status: "ok",
      clip: { id: "c1" },
    });
    expect(fake.rpcCalls).toEqual([
      [
        "burn_on_reveal",
        {
          p_clip_id: "c1",
          p_expect_key_id: "keyid",
          p_delete_after: new Date(0).toISOString(),
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("names no key for a request that named none, and finds none already gone", async () => {
    expect(await burnOnReveal(fakeDb, "c1", null, new Date(0), null, null)).toEqual({
      status: "gone",
    });
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("answers the database's refusal by its code", async () => {
    fake.answer = conflict("PT409", "key changed", "encryption");
    expect(await burnOnReveal(fakeDb, "c1", "keyid", new Date(0), null, null)).toEqual({
      status: "refused",
      reason: "key changed",
      code: "encryption",
    });
  });

  it("throws the database's other errors", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(burnOnReveal(fakeDb, "c1", null, new Date(0), null, null)).rejects.toMatchObject({
      message: "boom",
    });
  });
});

describe("deleteClipAsAuthorized", () => {
  const clip = { id: "c1", burn_after_read: true, key_id: "k1" };
  const deleted = {
    status: "ok",
    announce_on: {
      id: "c1",
      burn_after_read: true,
      encrypted: true,
      key_id: "k1",
      clip_links: [{ link_id: "l1", kind: "read" as const }],
    },
  };
  const KEY = "66666666-6666-4666-8666-666666666666";

  it("deletes the clip as authorized, queuing its files now, keeping the request's key", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00.000Z") });
    fake.answer = { data: deleted, error: null };
    expect(await deleteClipAsAuthorized(fakeDb, clip, KEY)).toEqual(deleted);
    expect(fake.rpcCalls).toEqual([
      [
        "delete_clip_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_key_id: "k1",
          p_delete_after: "2026-01-01T00:00:00.000Z",
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("names no key for a request that named none", async () => {
    fake.answer = { data: deleted, error: null };
    await deleteClipAsAuthorized(fakeDb, clip, null);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it.each(["gone", "changed"] as const)("passes on the outcome %s", async (status) => {
    fake.answer = { data: { status }, error: null };
    expect(await deleteClipAsAuthorized(fakeDb, clip, null)).toEqual({ status });
  });

  it.each([
    ["an outcome it doesn't know", { status: "deleted" }],
    ["ok without the channels its devices are on", { status: "ok" }],
  ])("throws on %s, instead of acting on it", async (_, data) => {
    fake.answer = { data, error: null };
    await expect(deleteClipAsAuthorized(fakeDb, clip, null)).rejects.toMatchObject({
      name: "ValiError",
    });
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(deleteClipAsAuthorized(fakeDb, clip, null)).rejects.toMatchObject({
      message: "boom",
    });
  });
});
