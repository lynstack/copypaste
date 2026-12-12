/**
 * The part of IndexedDB the app's stores use (`indexedDbStore`), over one Map per database:
 * requests and transactions call back on a later task, as the browser's do. `failNext` makes the
 * next transaction abort, undoing its writes. A database is upgraded the first time it is opened
 * (seeded through `dbs` or not), and a transaction is refused a store the upgrade didn't create;
 * `env.open` counts the connections not yet closed.
 */
export function fakeIndexedDb() {
  const dbs = new Map<string, Map<IDBValidKey, unknown>>();
  const later = (fn: () => void) => setTimeout(fn, 0);
  const env = { failNext: false, open: 0 };
  /** The stores each database's upgrade created. */
  const stores = new Map<string, Set<string>>();

  function transaction(data: Map<IDBValidKey, unknown>) {
    const tx = {
      error: null as DOMException | null,
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
      objectStore: () => store,
    };
    // An aborted transaction leaves the store as it found it.
    const before = new Map(data);
    let pending = 0;
    let ended = false;
    const settle = () => {
      if (pending > 0 || ended) return;
      ended = true;
      later(() => {
        if (env.failNext) {
          env.failNext = false;
          data.clear();
          before.forEach((value, key) => data.set(key, value));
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
    // A transaction no request was made in commits too, once its creator's task ends.
    later(settle);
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
        const fresh = !stores.has(name);
        const created = stores.get(name) ?? new Set<string>();
        stores.set(name, created);
        const data = dbs.get(name) ?? new Map<IDBValidKey, unknown>();
        dbs.set(name, data);
        env.open++;
        req.result = {
          createObjectStore: (store: string) => void created.add(store),
          transaction: (store: string, mode: IDBTransactionMode) => {
            if (!created.has(store)) throw new DOMException(`No store ${store}`, "NotFoundError");
            if (mode !== "readwrite") throw new DOMException("Only writes", "InvalidAccessError");
            return transaction(data);
          },
          close: () => void env.open--,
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
