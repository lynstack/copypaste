import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetStoredKey,
  forgetStoredKeyIf,
  loadStoredKey,
  storeKey,
  type StoredKey,
  watchStoredKey,
} from "./key-store";

/**
 * The part of IndexedDB the key store uses, over one Map per database: requests and
 * transactions call back on a later task, as the browser's do. `failNext` makes the next
 * transaction abort.
 */
function fakeIndexedDb() {
  const dbs = new Map<string, Map<IDBValidKey, unknown>>();
  const later = (fn: () => void) => setTimeout(fn, 0);
  const env = { failNext: false };

  function transaction(data: Map<IDBValidKey, unknown>) {
    const tx = {
      error: null as DOMException | null,
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
      objectStore: () => store,
    };
    let pending = 0;
    const settle = () => {
      if (pending > 0) return;
      later(() => {
        if (env.failNext) {
          env.failNext = false;
          tx.error = new DOMException("Quota exceeded", "QuotaExceededError");
          tx.onabort?.();
        } else tx.oncomplete?.();
      });
    };
    const request = <T>(run: () => T) => {
      pending++;
      const req = { result: undefined as T | undefined, onsuccess: null as (() => void) | null };
      later(() => {
        req.result = run();
        req.onsuccess?.();
        pending--;
        settle();
      });
      return req;
    };
    const store = {
      put: (value: unknown, key: IDBValidKey) => request(() => void data.set(key, value)),
      delete: (key: IDBValidKey) => request(() => void data.delete(key)),
      openCursor: () => {
        const keys = [...data.keys()];
        let i = 0;
        const cursorAt = (): unknown =>
          i < keys.length
            ? {
                key: keys[i],
                value: data.get(keys[i] as IDBValidKey),
                delete: () => void data.delete(keys[i] as IDBValidKey),
                continue: () => {
                  i++;
                  pending++;
                  later(() => {
                    req.result = cursorAt();
                    req.onsuccess?.();
                    pending--;
                    settle();
                  });
                },
              }
            : null;
        const req = request(cursorAt);
        return req;
      },
    };
    return tx;
  }

  const factory = {
    open: (name: string) => {
      const req = {
        result: undefined as unknown,
        error: null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
      };
      later(() => {
        const fresh = !dbs.has(name);
        const data = dbs.get(name) ?? new Map<IDBValidKey, unknown>();
        dbs.set(name, data);
        req.result = {
          createObjectStore: () => undefined,
          transaction: () => transaction(data),
          close: () => undefined,
        };
        if (fresh) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
    databases: async () => [...dbs.keys()].map((name) => ({ name, version: 1 })),
  };
  return { factory, dbs, env };
}

let fake: ReturnType<typeof fakeIndexedDb>;
const records = () => [...(fake.dbs.get("copypaste:keys")?.values() ?? [])];

async function aKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]);
}

/** The clip a key is kept for, unless a test keeps one before its clip was made. */
const CREATED_AT = "2026-01-01T00:00:00.000Z";

/** The key of a passphrase slot salted `salt`, kept until `until`. */
const kept = async (
  salt: string,
  until: number,
  keptAt = 0,
  createdAt: string | null = CREATED_AT,
): Promise<StoredKey> => ({
  slot: { kind: "passphrase", salt, unwrap: await aKey() },
  createdAt,
  keptAt,
  until,
});

beforeEach(() => {
  fake = fakeIndexedDb();
  vi.stubGlobal("indexedDB", fake.factory);
});

describe("the key store", () => {
  it("keeps a key for a clip and gives it back, under a hash of its name", async () => {
    const stored = await kept("keyid", Date.now() + 1_000);
    await storeKey("my-clip", stored);

    expect(await loadStoredKey("my-clip")).toEqual(stored);
    expect(await loadStoredKey("other-clip")).toBeNull();
    expect([...(fake.dbs.get("copypaste:keys")?.keys() ?? [])].join()).not.toContain("my-clip");
  });

  it("deletes every key that ran out, and unreadable records, when one is loaded", async () => {
    const now = Date.now();
    await storeKey("a", await kept("keyid", now));
    await storeKey("b", await kept("keyid", now - 1));
    await storeKey("c", await kept("keyid", now + 1));
    fake.dbs.get("copypaste:keys")?.set("junk", { slot: { salt: 1 } });

    expect(await loadStoredKey("a", now)).toBeNull();
    expect(records()).toHaveLength(1);
  });

  it("forgets a clip's key only when it is the one of the slot named", async () => {
    const newer = await kept("keyid2", Date.now() + 1_000);
    await storeKey("my-clip", newer);

    await forgetStoredKey("my-clip", "keyid");
    expect(await loadStoredKey("my-clip")).toEqual(newer);
    await forgetStoredKey("my-clip", "keyid2");
    expect(await loadStoredKey("my-clip")).toBeNull();
  });

  it("forgets a clip's key its test drops, opening no storage in a browser that kept none", async () => {
    await forgetStoredKeyIf("my-clip", () => true);
    expect(fake.dbs.size).toBe(0);

    await storeKey("my-clip", await kept("keyid", Date.now() + 1_000));
    await forgetStoredKeyIf("my-clip", () => true);
    expect(records()).toHaveLength(0);
  });

  it("asks the test of the clip's own key alone, and keeps a key it spares", async () => {
    const own = await kept("keyid", Date.now() + 1_000);
    await storeKey("my-clip", own);
    await storeKey("other-clip", await kept("keyid", Date.now() + 1_000));
    const asked: StoredKey[] = [];
    await forgetStoredKeyIf("my-clip", (stored) => {
      asked.push(stored);
      return false;
    });
    expect(asked).toEqual([own]);
    expect(records()).toHaveLength(2);
  });

  it("deletes a record missing the clip, the time it was kept for, or a slot's key", async () => {
    const { slot } = await kept("keyid", 0);
    const withoutClip = { slot, keptAt: 0, until: Date.now() + 1_000 };
    const withoutKeptAt = { slot, createdAt: null, until: 1e15 };
    const unknownKind = { ...(await kept("keyid", 1e15)), slot: { ...slot, kind: "other" } };
    const noUnwrapKey = { ...(await kept("keyid", 1e15)), slot: { ...slot, unwrap: "bytes" } };
    fake.dbs.set(
      "copypaste:keys",
      new Map<string, unknown>([
        ["no-clip", withoutClip],
        ["no-kept-at", withoutKeptAt],
        ["unknown-kind", unknownKind],
        ["no-unwrap-key", noUnwrapKey],
      ]),
    );
    await loadStoredKey("my-clip");
    expect(records()).toHaveLength(0);
  });

  it("fails when the browser refuses the write", async () => {
    fake.env.failNext = true;
    await expect(storeKey("my-clip", await kept("keyid", Date.now() + 1_000))).rejects.toThrow(
      /quota/i,
    );
  });

  it("opens the store to look in a browser that can't list its databases", async () => {
    const stored = await kept("salt", Date.now() + 1_000);
    await storeKey("my-clip", stored);
    vi.stubGlobal("indexedDB", { ...fake.factory, databases: undefined });
    expect(await loadStoredKey("my-clip")).toEqual(stored);
  });

  it("keeps and forgets a key in a browser that can't tell its other tabs", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const stop = watchStoredKey("my-clip", () => {});
    await storeKey("my-clip", await kept("salt", Date.now() + 1_000));
    await forgetStoredKey("my-clip", "salt");
    expect(records()).toHaveLength(0);
    stop();
  });

  it("deletes a record whose slot is not one", async () => {
    fake.dbs.set(
      "copypaste:keys",
      new Map<string, unknown>([
        ["null-slot", { slot: null, createdAt: null, keptAt: 0, until: 1e15 }],
        [
          "no-salt",
          { ...(await kept("salt", 1e15)), slot: { kind: "link", unwrap: await aKey() } },
        ],
      ]),
    );
    await loadStoredKey("my-clip");
    expect(records()).toHaveLength(0);
  });

  it("tells the other tabs which clip's key changed", async () => {
    const heard = vi.fn();
    const other = vi.fn();
    const stop = watchStoredKey("my-clip", heard);
    const stopOther = watchStoredKey("other-clip", other);

    await storeKey("my-clip", await kept("keyid", Date.now() + 1_000));
    await forgetStoredKey("my-clip", "keyid");
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(2));
    expect(other).not.toHaveBeenCalled();
    stop();
    stopOther();
  });
});
