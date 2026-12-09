import type * as DbModule from "@copypaste/db/queries";
import { beforeEach, expect, it, vi } from "vitest";
import { createApiRoutes } from "./api-routes.ts";
import { callRoute } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { testDeps } from "./test/test-deps.ts";

vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));

const { checkHealth } = createApiRoutes(testDeps());
const check = () => callRoute(checkHealth, {}, { method: "GET" });

beforeEach(resetWorld);

it.each([
  ["both reachable", true, true, 200, { ok: true }],
  ["the database down", false, true, 503, { error: "Unreachable: database" }],
  ["the store down", true, false, 503, { error: "Unreachable: storage" }],
  ["both down", false, false, 503, { error: "Unreachable: database, storage" }],
  // A host that runs without a file store has none to reach.
  ["no file store, the database reachable", true, null, 200, { ok: true }],
  ["no file store, the database down", false, null, 503, { error: "Unreachable: database" }],
])("answers with %s", async (_, database, store, status, body) => {
  world.databaseReachable = database;
  world.hasFileStore = store !== null;
  world.storeReachable = store ?? false;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const res = await check();
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual(body);
});
