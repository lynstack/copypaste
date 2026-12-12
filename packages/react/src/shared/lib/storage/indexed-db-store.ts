/** An IndexedDB database holding one object store, both named (`appStorageKey` for `db`). */
export type IndexedDbStoreName = { db: string; store: string };

/** The version every app database is opened at: each holds its one store from the start. */
export const INDEXED_DB_VERSION = 1;

/**
 * The object store `name`: `transact` runs work in one read-write transaction, opening the
 * database (and creating it with its store) for that transaction alone; `mayExist` says whether
 * the database may already exist, without creating it.
 */
export function indexedDbStore({ db: dbName, store: storeName }: IndexedDbStoreName) {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, INDEXED_DB_VERSION);
      req.onupgradeneeded = () => req.result.createObjectStore(storeName);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"));
    });
  }

  return {
    /**
     * Runs `work` in one read-write transaction; resolves the result its returned function gives
     * once the transaction commits, and rejects when it fails or aborts.
     */
    async transact<T>(work: (store: IDBObjectStore) => () => T): Promise<T> {
      const db = await open();
      try {
        return await new Promise<T>((resolve, reject) => {
          const tx = db.transaction(storeName, "readwrite");
          const result = work(tx.objectStore(storeName));
          tx.oncomplete = () => resolve(result());
          tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
          tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
        });
      } finally {
        db.close();
      }
    },

    /** Whether the database may exist: false only where the browser lists its databases. */
    async mayExist(): Promise<boolean> {
      if (typeof indexedDB.databases !== "function") return true;
      const dbs = await indexedDB.databases();
      return dbs.some((db) => db.name === dbName);
    },
  };
}
