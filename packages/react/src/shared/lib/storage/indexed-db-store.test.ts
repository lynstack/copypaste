import { beforeEach, describe, expect, it, vi } from "vitest";
import { indexedDbStore } from "./indexed-db-store";
import { fakeIndexedDb } from "../../../../test/fake-indexed-db";

const NAME = { db: "copypaste:things", store: "things" };
let fake: ReturnType<typeof fakeIndexedDb>;

beforeEach(() => {
  fake = fakeIndexedDb();
  vi.stubGlobal("indexedDB", fake.factory);
});

describe("indexedDbStore", () => {
  it("commits a transaction's writes, then resolves what its work returns", async () => {
    const store = indexedDbStore(NAME);
    let committed = false;
    const result = await store.transact((s) => {
      s.put("a value", "a key");
      return () => {
        committed = fake.dbs.get(NAME.db)?.get("a key") === "a value";
        return "done";
      };
    });
    expect(result).toBe("done");
    expect(committed).toBe(true);
    expect(fake.env.open).toBe(0);
  });

  it("rejects with the error of a transaction that aborts, which wrote nothing", async () => {
    const store = indexedDbStore(NAME);
    fake.env.failNext = true;
    const writing = store.transact((s) => {
      s.put("a value", "a key");
      return () => "never";
    });
    await expect(writing).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(fake.env.open).toBe(0);
    expect(fake.dbs.get(NAME.db)?.has("a key")).toBe(false);
  });

  it("rejects when the database can't be opened", async () => {
    const error = new DOMException("Blocked", "UnknownError");
    vi.stubGlobal("indexedDB", {
      open: () => {
        const req = { error, onerror: null as (() => void) | null };
        setTimeout(() => req.onerror?.());
        return req;
      },
    });
    await expect(indexedDbStore(NAME).transact(() => () => "never")).rejects.toBe(error);
  });

  it("says the database may exist only once it was created", async () => {
    const store = indexedDbStore(NAME);
    await expect(store.mayExist()).resolves.toBe(false);
    await indexedDbStore({ db: "copypaste:other", store: "other" }).transact(() => () => null);
    await expect(store.mayExist()).resolves.toBe(false);
    await store.transact(() => () => null);
    await expect(store.mayExist()).resolves.toBe(true);
  });

  it("says the database may exist in a browser that can't list its databases", async () => {
    vi.stubGlobal("indexedDB", { ...fake.factory, databases: undefined });
    await expect(indexedDbStore(NAME).mayExist()).resolves.toBe(true);
  });
});
