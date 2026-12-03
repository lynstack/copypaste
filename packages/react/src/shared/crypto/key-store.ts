"use client";

import type { SlotKind } from "@copypaste/crypto/clip-keys";
import { appStorageKey, clipStorageKey } from "#/shared/lib";

// A CryptoKey survives IndexedDB's structured clone with `extractable: false` intact, so the
// page can use a stored key but never read its bytes; no passphrase nor link secret is stored.
/** Where the keys are kept: the database, and the object store in it. */
export const KEY_STORE = { db: appStorageKey("keys"), store: "keys" } as const;
const { db: DB_NAME, store: STORE } = KEY_STORE;
// Tells this browser's other tabs which clip's kept key changed, by its hashed record id.
const CHANGES = appStorageKey("key-changes");

/**
 * The key of a slot a clip opens through, kept on this device: the slot's kind and salt, and the
 * key that opens it (`SlotOpener`'s `unwrap`), which can't seal into it. It opens the clip's key as
 * long as the clip keeps the slot, through new keys of the clip too. `createdAt`: the clip the key
 * was kept for, null when none was made yet. `keptAt` and `until`: epoch ms, this device's clock.
 */
export type StoredKey = {
  slot: { kind: SlotKind; salt: string; unwrap: CryptoKey };
  createdAt: string | null;
  keptAt: number;
  until: number;
};

const recordId = (slug: string) => clipStorageKey("key", slug);

function isStoredKey(value: unknown): value is StoredKey {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<StoredKey>;
  return (
    typeof v.slot === "object" &&
    v.slot !== null &&
    v.slot.unwrap instanceof CryptoKey &&
    (v.slot.kind === "passphrase" || v.slot.kind === "link") &&
    typeof v.slot.salt === "string" &&
    (typeof v.createdAt === "string" || v.createdAt === null) &&
    typeof v.keptAt === "number" &&
    typeof v.until === "number"
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"));
  });
}

/** Whether this browser may hold a kept key; true where it can't tell. */
async function storeMayExist(): Promise<boolean> {
  if (typeof indexedDB.databases !== "function") return true;
  const dbs = await indexedDB.databases();
  return dbs.some((db) => db.name === DB_NAME);
}

/** Runs `work` in one read-write transaction; resolves its result once the transaction commits. */
async function inStore<T>(work: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const result = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result());
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

/**
 * Walks every kept key, deleting those run out by `now` (and any unreadable record); resolves
 * the live record under `id`, which `drop` may delete too.
 */
function sweep(
  id: string,
  now: number,
  drop: (stored: StoredKey) => boolean,
): Promise<StoredKey | null> {
  return inStore((store) => {
    let found: StoredKey | null = null;
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return;
      const value: unknown = c.value;
      if (!isStoredKey(value) || value.until <= now) c.delete();
      else if (c.key === id && drop(value)) c.delete();
      else if (c.key === id) found = value;
      c.continue();
    };
    return () => found;
  });
}

function announce(id: string) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANGES);
  channel.postMessage(id);
  channel.close();
}

/** Keeps the key for the clip `slug` until `stored.until` (epoch ms, this device's clock). */
export async function storeKey(slug: string, stored: StoredKey): Promise<void> {
  const id = recordId(slug);
  await inStore((store) => {
    store.put(stored, id);
    return () => undefined;
  });
  announce(id);
}

/**
 * Deletes every kept key that ran out, this clip's or another's, and resolves the one kept for
 * `slug`, null when there is none. Opens no storage in a browser that never kept a key.
 */
export async function loadStoredKey(slug: string, now = Date.now()): Promise<StoredKey | null> {
  if (!(await storeMayExist())) return null;
  return await sweep(recordId(slug), now, () => false);
}

/**
 * Deletes the key kept for `slug` if it is the one of the slot salted `salt`, never a newer one,
 * and every key that ran out. Opens no storage in a browser that never kept a key.
 */
export async function forgetStoredKey(slug: string, salt: string): Promise<void> {
  await forgetStoredKeyIf(slug, (stored) => stored.slot.salt === salt);
}

/**
 * Deletes the key kept for `slug` if `drops` says so, and every key that ran out. Opens no
 * storage in a browser that never kept a key.
 */
export async function forgetStoredKeyIf(
  slug: string,
  drops: (stored: StoredKey) => boolean,
  now = Date.now(),
): Promise<void> {
  if (!(await storeMayExist())) return;
  const id = recordId(slug);
  await sweep(id, now, drops);
  announce(id);
}

/** Calls `onChange` when another tab of this browser keeps or forgets the key for `slug`. */
export function watchStoredKey(slug: string, onChange: () => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const id = recordId(slug);
  const channel = new BroadcastChannel(CHANGES);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (event.data === id) onChange();
  };
  return () => channel.close();
}
