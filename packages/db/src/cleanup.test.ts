import { beforeEach, describe, expect, it } from "vitest";
import {
  claimDueStorageObjects,
  reclaimExpired,
  countDueStorageObjects,
  databaseSizeBytes,
  fileStorageBytes,
  forgetStorageObjects,
  postponeStorageObjects,
} from "./cleanup.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

describe("reclaimExpired", () => {
  it("runs the cleanup's own default batch, as pg_cron does", async () => {
    fake.answer = { data: 3, error: null };
    expect(await reclaimExpired(fakeDb)).toBe(3);
    expect(fake.rpcCalls).toEqual([["reclaim_expired", {}]]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(reclaimExpired(fakeDb)).rejects.toMatchObject({ message: "boom" });
  });
});

describe("claimDueStorageObjects", () => {
  it("claims at most `limit` objects whose deletion is due", async () => {
    fake.answer = { data: ["c/a", "c/b"], error: null };
    expect(await claimDueStorageObjects(fakeDb, 2)).toEqual(["c/a", "c/b"]);
    expect(fake.rpcCalls).toEqual([["claim_due_storage_objects", { p_limit: 2 }]]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(claimDueStorageObjects(fakeDb, 2)).rejects.toMatchObject({ message: "boom" });
  });
});

describe("fileStorageBytes", () => {
  it("asks the database how many bytes the site's files take", async () => {
    fake.answer = { data: 4321, error: null };
    expect(await fileStorageBytes(fakeDb)).toBe(4321);
    expect(fake.rpcCalls).toEqual([["file_storage_bytes", {}]]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(fileStorageBytes(fakeDb)).rejects.toMatchObject({ message: "boom" });
  });
});

describe("databaseSizeBytes", () => {
  it("asks the database how many bytes it takes", async () => {
    fake.answer = { data: 1234, error: null };
    expect(await databaseSizeBytes(fakeDb)).toBe(1234);
    expect(fake.rpcCalls).toEqual([["database_size_bytes", {}]]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(databaseSizeBytes(fakeDb)).rejects.toMatchObject({ message: "boom" });
  });
});

describe("forgetStorageObjects", () => {
  it("forgets every path in one call, in its body rather than a URL", async () => {
    const paths = Array.from({ length: 1_000 }, (_, i) => `${i}/${crypto.randomUUID()}`);
    fake.answer = { data: 999, error: null };
    expect(await forgetStorageObjects(fakeDb, paths)).toBe(999);
    expect(fake.rpcCalls).toEqual([["forget_storage_objects", { p_paths: paths }]]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(forgetStorageObjects(fakeDb, ["p"])).rejects.toMatchObject({ message: "boom" });
  });
});

describe("postponeStorageObjects", () => {
  it("puts off the paths by the delay, in one call", async () => {
    fake.answer = { data: 1, error: null };
    expect(await postponeStorageObjects(fakeDb, ["a", "b"], 3600)).toBe(1);
    expect(fake.rpcCalls).toEqual([
      ["postpone_storage_objects", { p_paths: ["a", "b"], p_delay_seconds: 3600 }],
    ]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(postponeStorageObjects(fakeDb, ["p"], 1)).rejects.toMatchObject({
      message: "boom",
    });
  });
});

describe("countDueStorageObjects", () => {
  it("asks how many objects are due", async () => {
    fake.answer = { data: 7, error: null };
    expect(await countDueStorageObjects(fakeDb)).toBe(7);
    expect(fake.rpcCalls).toEqual([["count_due_storage_objects", {}]]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(countDueStorageObjects(fakeDb)).rejects.toMatchObject({ message: "boom" });
  });
});
