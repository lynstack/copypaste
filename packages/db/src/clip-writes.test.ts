import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  burnClip,
  deleteClipAsAuthorized,
  deleteExpiredClip,
  createClip,
  updateClipAtVersion,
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
    salt: null,
    key_check: null,
    key_kind: null,
    kdf_iterations: null,
    burn_after_read: false,
    owner_token_hash: "h",
    expires_at: null,
    kept_days: 3,
  } as const;
  const KEY = "66666666-6666-4666-8666-666666666666";

  it("sends days to keep it only with no expiry, a fixed one keeping none", async () => {
    fake.answer = { data: { id: "c1", ...clip }, error: null };
    const fixed = { ...clip, expires_at: "2026-01-01T00:15:00.000Z", kept_days: undefined };
    await createClip(fakeDb, fixed, null);
    expect(fake.rpcCalls[0]?.[1]).not.toHaveProperty("p_kept_days");
    expect(fake.rpcCalls[0]?.[1]).toMatchObject({ p_expires_at: fixed.expires_at });
  });

  it("returns the clip it created, keeping the request's key with it", async () => {
    const keyed = {
      ...clip,
      encrypted: true,
      salt: "salt",
      key_check: "check",
      key_kind: "passphrase",
      kdf_iterations: 600_000,
    } as const;
    fake.answer = { data: { id: "c1", ...keyed }, error: null };
    expect(await createClip(fakeDb, keyed, KEY)).toMatchObject({ id: "c1" });
    expect(fake.rpcCalls[0]).toEqual([
      "create_clip",
      {
        p_slug: "my-clip",
        p_content: "",
        p_crdt_state: null,
        p_crdt_snapshot: null,
        p_last_save_id: null,
        p_encrypted: true,
        p_salt: "salt",
        p_key_check: "check",
        p_key_kind: "passphrase",
        p_kdf_iterations: 600_000,
        p_burn_after_read: false,
        p_owner_token_hash: "h",
        p_expires_at: null,
        p_kept_days: 3,
        p_idempotency_key: KEY,
      },
    ]);
  });

  it("names no key for a request that named none", async () => {
    await createClip(fakeDb, clip, null);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("returns null when another request took the name first", async () => {
    expect(await createClip(fakeDb, clip, null)).toBeNull();
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(createClip(fakeDb, clip, null)).rejects.toMatchObject({ message: "boom" });
  });
});

describe("updateClipAtVersion", () => {
  it("writes only over the version it was given, keeping the request's key", async () => {
    fake.answer = { data: { id: "c1", version: 5 }, error: null };
    const KEY = "66666666-6666-4666-8666-666666666666";
    const result = await updateClipAtVersion(
      fakeDb,
      { id: "c1", version: 4 },
      { content: "new" },
      KEY,
    );
    expect(result).toEqual({ status: "ok", clip: { id: "c1", version: 5 } });
    expect(fake.rpcCalls[0]).toEqual([
      "update_clip_at_version",
      { p_clip_id: "c1", p_version: 4, p_change: { content: "new" }, p_idempotency_key: KEY },
    ]);
  });

  it("says the clip moved on when no row matched", async () => {
    expect(await updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null)).toEqual({
      status: "notAtVersion",
    });
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("passes on the database's own refusal, with its reason and the code its hint names", async () => {
    fake.answer = conflict("PT409", "Remove files first", "filesBlockEncryption");
    expect(await updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null)).toEqual({
      status: "refused",
      reason: "Remove files first",
      code: "filesBlockEncryption",
    });
    fake.answer = conflict("PT409", "Some other refusal");
    expect(await updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null)).toEqual({
      status: "refused",
      reason: "Some other refusal",
      code: null,
    });
  });

  it("throws any other error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(
      updateClipAtVersion(fakeDb, { id: "c1", version: 4 }, {}, null),
    ).rejects.toMatchObject({
      message: "boom",
    });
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

describe("burnClip", () => {
  const KEY = "66666666-6666-4666-8666-666666666666";

  it("burns the clip under the key it was checked against, keeping the request's key", async () => {
    fake.answer = { data: { id: "c1" }, error: null };
    expect(await burnClip(fakeDb, "c1", "salt", new Date(0), KEY)).toEqual({
      status: "ok",
      clip: { id: "c1" },
    });
    expect(fake.rpcCalls).toEqual([
      [
        "burn_clip",
        {
          p_clip_id: "c1",
          p_expect_salt: "salt",
          p_delete_after: new Date(0).toISOString(),
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("names no key for a request that named none, and finds none already gone", async () => {
    expect(await burnClip(fakeDb, "c1", null, new Date(0), null)).toEqual({ status: "gone" });
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("answers the database's refusal by its code", async () => {
    fake.answer = conflict("PT409", "key changed", "encryption");
    expect(await burnClip(fakeDb, "c1", "salt", new Date(0), null)).toEqual({
      status: "refused",
      reason: "key changed",
      code: "encryption",
    });
  });

  it("throws the database's other errors", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(burnClip(fakeDb, "c1", null, new Date(0), null)).rejects.toMatchObject({
      message: "boom",
    });
  });
});

describe("deleteClipAsAuthorized", () => {
  const clip = { id: "c1", burn_after_read: true };
  const KEY = "66666666-6666-4666-8666-666666666666";

  it("deletes the clip as authorized, queuing its files now, keeping the request's key", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00.000Z") });
    fake.answer = { data: "ok", error: null };
    expect(await deleteClipAsAuthorized(fakeDb, clip, KEY)).toBe("ok");
    expect(fake.rpcCalls).toEqual([
      [
        "delete_clip_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_delete_after: "2026-01-01T00:00:00.000Z",
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("names no key for a request that named none", async () => {
    fake.answer = { data: "ok", error: null };
    await deleteClipAsAuthorized(fakeDb, clip, null);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it.each(["ok", "gone", "changed"] as const)("passes on the outcome %s", async (outcome) => {
    fake.answer = { data: outcome, error: null };
    expect(await deleteClipAsAuthorized(fakeDb, clip, null)).toBe(outcome);
  });

  it("throws on an outcome it doesn't know, instead of acting on it", async () => {
    fake.answer = { data: "deleted", error: null };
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
