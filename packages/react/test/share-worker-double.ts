import { defined } from "@copypaste/vitest-config";
import { vi } from "vitest";
import { SHARE_FIELDS, shareWorkerSource } from "#/shared/share-target";
import type { fakeIndexedDb } from "./fake-indexed-db";

type Listener = (event: never) => void;

export const SHARE_ORIGIN = "https://copy.example";

/**
 * The share worker's script for the home page `home`, run in a scope of the test's over `db`
 * (`fakeIndexedDb`): resolves the worker's response to a request, undefined when it leaves it to
 * the network.
 */
export function runShareWorker(db: ReturnType<typeof fakeIndexedDb>, home = "/") {
  const listeners = new Map<string, Listener>();
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
    location: { origin: SHARE_ORIGIN },
    indexedDB: db.factory,
    crypto,
  };
  new Function("self", shareWorkerSource(home))(scope);
  return async (request: Request): Promise<Response | undefined> => {
    let response: Promise<Response> | undefined;
    const event = { request, respondWith: (r: Promise<Response>) => (response = r) };
    defined(listeners.get("fetch"))(event as never);
    return await response;
  };
}

/** What another app shares: strings as they are, files under `files`. */
export type SharedFields = { title?: string; text?: string; url?: string; files?: File[] };

/**
 * The manifest's share target's post of `fields` to the folder below `basePath`: a request whose
 * form is `fields` as they are, for a test environment whose `FormData` a `Request` can't encode
 * (jsdom's).
 */
export function sharePost(fields: SharedFields, basePath = ""): Request {
  const form = new FormData();
  for (const name of ["title", "text", "url"] as const) {
    const value = fields[name];
    if (value !== undefined) form.set(SHARE_FIELDS[name], value);
  }
  for (const file of fields.files ?? []) form.append(SHARE_FIELDS.files, file);
  const request = new Request(`${SHARE_ORIGIN}${basePath}/clip-share/`, { method: "POST" });
  return Object.assign(request, { formData: async () => form });
}
