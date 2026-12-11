import { COPY_LANDS_WITHIN_SECONDS, UPLOAD_LANDS_WITHIN_SECONDS } from "@copypaste/core/limits";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import {
  beginClipFileCopyAsAuthorized,
  confirmClipFileAsAuthorized,
  registerClipFileAsAuthorized,
  removeClipFileAsAuthorized,
  removePendingClipFileAsAuthorized,
} from "./clip-files.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

const clip = { id: "c1", burn_after_read: true, key_id: "k1" };
const KEY = "66666666-6666-4666-8666-666666666666";

describe("registerClipFileAsAuthorized", () => {
  const file = {
    fileId: "f",
    storagePath: "c1/f",
    name: "n",
    mime: "m",
    size: 1,
    maxFiles: 10,
    maxStoredBytes: 1000,
    linkWindowSeconds: 60,
    confirmBy: new Date(0),
    keyId: "s",
    wrappedKey: "w",
    idempotencyKey: KEY,
  };

  it("registers the file over the clip as authorized, keeping the request's key", async () => {
    fake.answer = { data: "ok", error: null };
    expect(await registerClipFileAsAuthorized(fakeDb, clip, file, null)).toBe("ok");
    expect(fake.rpcCalls).toEqual([
      [
        "register_clip_file_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_file_id: "f",
          p_storage_path: "c1/f",
          p_upload_path: "c1/f.upload",
          p_name: "n",
          p_mime: "m",
          p_size: 1,
          p_max_files: 10,
          p_link_window: "60 seconds",
          p_confirm_by: new Date(0).toISOString(),
          p_upload_window: `${UPLOAD_LANDS_WITHIN_SECONDS} seconds`,
          p_key_id: "s",
          p_wrapped_key: "w",
          p_max_stored_bytes: 1000,
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("names no key for a request that named none", async () => {
    fake.answer = { data: "ok", error: null };
    await registerClipFileAsAuthorized(fakeDb, clip, { ...file, idempotencyKey: null }, null);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_idempotency_key");
  });

  it("names no room for a site that sets no limit on its files", async () => {
    fake.answer = { data: "ok", error: null };
    await registerClipFileAsAuthorized(fakeDb, clip, { ...file, maxStoredBytes: null }, null);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_max_stored_bytes");
  });

  it.each(["ok", "gone", "changed", "full", "storageFull", "encryption", "replayed"] as const)(
    "passes on the outcome %s",
    async (outcome) => {
      fake.answer = { data: outcome, error: null };
      expect(await registerClipFileAsAuthorized(fakeDb, clip, file, null)).toBe(outcome);
    },
  );

  it("throws on an outcome it doesn't know, instead of acting on it", async () => {
    fake.answer = { data: "deleted", error: null };
    await expect(registerClipFileAsAuthorized(fakeDb, clip, file, null)).rejects.toMatchObject({
      name: "ValiError",
    });
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(registerClipFileAsAuthorized(fakeDb, clip, file, null)).rejects.toMatchObject({
      message: "boom",
    });
  });
});

describe("removeClipFileAsAuthorized", () => {
  it("removes the file from the clip as authorized", async () => {
    const announceOn = {
      id: "c1",
      burn_after_read: true,
      encrypted: true,
      key_id: "k1",
      clip_links: [{ link_id: "l1", kind: "read" as const }],
    };
    fake.answer = { data: { status: "ok", version: 5, announce_on: announceOn }, error: null };
    expect(await removeClipFileAsAuthorized(fakeDb, clip, "f")).toEqual({
      status: "ok",
      version: 5,
      announce_on: announceOn,
    });
    expect(fake.rpcCalls).toEqual([
      [
        "remove_clip_file_as_authorized",
        { p_clip_id: "c1", p_burn_after_read: true, p_key_id: "k1", p_file_id: "f" },
      ],
    ]);
  });

  it.each([{ status: "gone" }, { status: "changed" }])("passes on the outcome %o", async (data) => {
    fake.answer = { data, error: null };
    expect(await removeClipFileAsAuthorized(fakeDb, clip, "f")).toEqual(data);
  });

  it.each([{ status: "ok" }, { status: "deleted" }])(
    "throws on an answer it doesn't know, %o, instead of acting on it",
    async (data) => {
      fake.answer = { data, error: null };
      await expect(removeClipFileAsAuthorized(fakeDb, clip, "f")).rejects.toMatchObject({
        name: "ValiError",
      });
    },
  );

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(removeClipFileAsAuthorized(fakeDb, clip, "f")).rejects.toMatchObject({
      message: "boom",
    });
  });
});

describe("removePendingClipFileAsAuthorized", () => {
  it("removes the pending file from the clip as authorized", async () => {
    fake.answer = { data: "ok", error: null };
    expect(await removePendingClipFileAsAuthorized(fakeDb, clip, "f")).toBe("ok");
    expect(fake.rpcCalls).toEqual([
      [
        "remove_pending_clip_file_as_authorized",
        { p_clip_id: "c1", p_burn_after_read: true, p_key_id: "k1", p_file_id: "f" },
      ],
    ]);
  });

  it.each(["gone", "changed", "confirmed"])("passes on the outcome %s", async (data) => {
    fake.answer = { data, error: null };
    expect(await removePendingClipFileAsAuthorized(fakeDb, clip, "f")).toBe(data);
  });

  it("throws on an answer it doesn't know instead of acting on it", async () => {
    fake.answer = { data: "removed", error: null };
    await expect(removePendingClipFileAsAuthorized(fakeDb, clip, "f")).rejects.toMatchObject({
      name: "ValiError",
    });
  });
});

describe("beginClipFileCopyAsAuthorized", () => {
  const copy = { id: "f", copyPath: "c1/f.attempt" };

  it("begins a copy of the upload of the clip as authorized, at the key given, for as long as a copy may take to land", async () => {
    fake.answer = { data: "ok", error: null };
    expect(await beginClipFileCopyAsAuthorized(fakeDb, clip, copy)).toBe("ok");
    expect(fake.rpcCalls).toEqual([
      [
        "begin_clip_file_copy_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_key_id: "k1",
          p_file_id: "f",
          p_copy_path: "c1/f.attempt",
          p_copy_window: `${COPY_LANDS_WITHIN_SECONDS} seconds`,
        },
      ],
    ]);
  });

  it.each(["gone", "changed", "confirmed", "expired"])("passes on the outcome %s", async (data) => {
    fake.answer = { data, error: null };
    expect(await beginClipFileCopyAsAuthorized(fakeDb, clip, copy)).toBe(data);
  });

  it("throws on an answer it doesn't know instead of acting on it", async () => {
    fake.answer = { data: "copied", error: null };
    await expect(beginClipFileCopyAsAuthorized(fakeDb, clip, copy)).rejects.toMatchObject({
      name: "ValiError",
    });
  });
});

describe("confirmClipFileAsAuthorized", () => {
  const confirmed = { id: "f", storagePath: "c1/f.attempt", size: 7, fileDays: 3 };

  it("confirms the upload of the clip as authorized, at its copy, with its real size and days", async () => {
    fake.answer = { data: { status: "expired" }, error: null };
    expect(await confirmClipFileAsAuthorized(fakeDb, clip, confirmed)).toEqual({
      status: "expired",
    });
    expect(fake.rpcCalls).toEqual([
      [
        "confirm_clip_file_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_key_id: "k1",
          p_file_id: "f",
          p_storage_path: "c1/f.attempt",
          p_size: 7,
          p_file_days: 3,
        },
      ],
    ]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(confirmClipFileAsAuthorized(fakeDb, clip, confirmed)).rejects.toMatchObject({
      message: "boom",
    });
  });
});
