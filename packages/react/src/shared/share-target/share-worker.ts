import {
  SHARE_ERROR_PARAM,
  SHARE_ERRORS,
  SHARE_FIELDS,
  SHARE_MAX_BYTES,
  SHARE_TTL_MS,
  SHARED_STORE,
} from "./shared-entry";
import { INDEXED_DB_VERSION } from "../lib";

/** Bytes a share's body may hold past `SHARE_MAX_BYTES` to be read: its form's own encoding. */
export const SHARE_FORM_OVERHEAD_BYTES = 1024 * 1024;

/**
 * The share worker's script, which a host serves at `SHARE_WORKER_FILE`: a service worker whose
 * scope is `SHARE_FOLDER` alone, where the manifest's share target posts. It keeps what was shared
 * in `SHARED_STORE`, for the home page at `home` to offer, and sends the browser there (303), with
 * `SHARE_ERROR_PARAM` when it kept nothing; none of it reaches the network. Before keeping a share
 * it deletes those waiting past `SHARE_TTL_MS`, then the oldest until the rest and the new one fit
 * in `SHARE_MAX_BYTES`. A share with nothing in it opens the home page alone. Any other request
 * goes to the network.
 */
export function shareWorkerSource(home: string): string {
  const constants = {
    DB: SHARED_STORE.db,
    STORE: SHARED_STORE.store,
    VERSION: INDEXED_DB_VERSION,
    HOME: home,
    PARAM: SHARE_ERROR_PARAM,
    ERRORS: SHARE_ERRORS,
    FIELDS: SHARE_FIELDS,
    MAX_BYTES: SHARE_MAX_BYTES,
    TTL_MS: SHARE_TTL_MS,
  };
  return `"use strict";
const { DB, STORE, VERSION, HOME, PARAM, ERRORS, FIELDS, MAX_BYTES, TTL_MS } = ${JSON.stringify(constants)};
const FORM_OVERHEAD = ${SHARE_FORM_OVERHEAD_BYTES};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "POST") return;
  event.respondWith(receive(event.request));
});

/** The home page, told \`error\` when there is one. */
function back(error) {
  const url = new URL(HOME, self.location.origin);
  if (error) url.searchParams.set(PARAM, error);
  return Response.redirect(url.href, 303);
}

async function receive(request) {
  try {
    // A body declared too large is refused before it is read into memory; the form's own
    // boundaries and headers get room of their own.
    const declared = Number(request.headers.get("content-length"));
    if (declared > MAX_BYTES + FORM_OVERHEAD) return back(ERRORS.tooLarge);
    const form = await request.formData();
    const field = (name) => {
      const value = form.get(name);
      return typeof value === "string" ? value : "";
    };
    const files = form.getAll(FIELDS.files).filter((f) => typeof f !== "string" && f.size > 0);
    const share = { title: field(FIELDS.title), text: field(FIELDS.text), url: field(FIELDS.url) };
    const encoder = new TextEncoder();
    const textBytes = [share.title, share.text, share.url]
      .reduce((sum, part) => sum + encoder.encode(part).length, 0);
    const bytes = files.reduce((sum, file) => sum + file.size, textBytes);
    if (bytes === 0) return back(null);
    if (bytes > MAX_BYTES) return back(ERRORS.tooLarge);
    await keep({ sharedAt: Date.now(), bytes, ...share, files });
    return back(null);
  } catch {
    return back(ERRORS.failed);
  }
}

function open() {
  return new Promise((resolve, reject) => {
    const req = self.indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Keeps \`share\`, deleting first what ran out, then the oldest until it fits; one transaction. */
async function keep(share) {
  const db = await open();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const waiting = [];
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (c) {
          const { sharedAt, bytes } = c.value ?? {};
          const fresh = typeof sharedAt === "number" && share.sharedAt - sharedAt < TTL_MS;
          if (fresh && typeof bytes === "number") waiting.push({ key: c.key, sharedAt, bytes });
          else c.delete();
          c.continue();
          return;
        }
        waiting.sort((a, b) => b.sharedAt - a.sharedAt);
        let total = share.bytes;
        for (const kept of waiting) {
          total += kept.bytes;
          if (total > MAX_BYTES) store.delete(kept.key);
        }
        store.put(share, self.crypto.randomUUID());
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
`;
}
