import { SHARE_WORKER_FILE, SHARE_FOLDER } from "@copypaste/core/paths";
import { SHARE_TTL_MS, SHARED_STORE, type StoredShare } from "./shared-entry";
import { clientConfig } from "../config";
import { indexedDbStore, registerServiceWorker } from "../lib";

/** A share waiting in this browser (`StoredShare`), by the id it is discarded by. */
export type WaitingShare = StoredShare & { id: string };

const shares = indexedDbStore(SHARED_STORE);

const isText = (value: unknown): value is string => typeof value === "string";

function isStoredShare(value: unknown): value is StoredShare {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<StoredShare>;
  return (
    typeof v.sharedAt === "number" &&
    typeof v.bytes === "number" &&
    isText(v.title) &&
    isText(v.text) &&
    isText(v.url) &&
    Array.isArray(v.files) &&
    v.files.every((file) => file instanceof Blob)
  );
}

/**
 * Registers the share worker, so a share reaches this browser's storage and never the network.
 * Every page registers it: the installed app may be shared to before its home page is opened.
 */
export function registerShareWorker(): Promise<ServiceWorker | null> {
  const { basePath } = clientConfig();
  return registerServiceWorker(`${basePath}/${SHARE_WORKER_FILE}`, `${basePath}/${SHARE_FOLDER}`);
}

/**
 * The shares waiting in this browser, oldest first, having deleted those past `SHARE_TTL_MS` by
 * `now` and any unreadable record. Each stays until `discardShares`. Opens no storage in a
 * browser no share ever reached.
 */
export async function waitingShares(now = Date.now()): Promise<WaitingShare[]> {
  if (!(await shares.mayExist())) return [];
  const found = await shares.transact((store) => {
    const waiting: WaitingShare[] = [];
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return;
      const value: unknown = c.value;
      if (isStoredShare(value) && now - value.sharedAt < SHARE_TTL_MS && isText(c.key)) {
        waiting.push({ ...value, id: c.key });
      } else c.delete();
      c.continue();
    };
    return () => waiting;
  });
  return found.sort((a, b) => a.sharedAt - b.sharedAt);
}

/** Deletes the waiting shares `ids`: used in a clip, or discarded. */
export async function discardShares(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await shares.transact((store) => {
    for (const id of ids) store.delete(id);
    return () => undefined;
  });
}

/**
 * The text of `share` as one, each part on a line of its own: its title, text and link, leaving
 * out one the text already holds (an app often puts the link in the text, the title too).
 */
export function shareText(share: Pick<StoredShare, "title" | "text" | "url">): string {
  const parts = [share.text];
  if (share.title && !share.text.includes(share.title)) parts.unshift(share.title);
  if (share.url && !share.text.includes(share.url)) parts.push(share.url);
  return parts.filter((part) => part !== "").join("\n");
}
