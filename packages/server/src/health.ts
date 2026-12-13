import { randomUUID } from "node:crypto";
import { findAndCountAppliedRequest } from "@copypaste/db/queries";
import { handle, HttpError, json } from "./http.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * The parts of the server a health check asks after, and how each is reached cheaply; a host that
 * runs without a file store has none to reach.
 */
const PARTS: Record<"database" | "storage", (deps: ServerDeps) => Promise<unknown>> = {
  // One indexed read of a key no request holds: no clip is read, nothing written.
  database: (deps) => findAndCountAppliedRequest(deps.db(), randomUUID(), null),
  // A HEAD of a key nothing stores: a 404 the store returned means it is reachable.
  storage: async (deps) => deps.storage()?.objectSize(`health/${randomUUID()}`),
};

/**
 * Whether the server reaches its database and its file store, when it runs one: 200
 * `{ ok: true }`, else 503 naming the parts it couldn't reach (logged as `request_failed`).
 * Responds with a status only, so it runs with no password, for a container's or a load
 * balancer's health check.
 */
export const checkHealth = handle(async (deps: ServerDeps) => {
  const reached = await Promise.all(
    Object.entries(PARTS).map(async ([part, reach]) => {
      try {
        await reach(deps);
        return null;
      } catch {
        return part;
      }
    }),
  );
  const unreachable = reached.filter((part) => part !== null);
  if (unreachable.length > 0) {
    throw new HttpError(503, `Unreachable: ${unreachable.join(", ")}`);
  }
  return json({ ok: true });
});
