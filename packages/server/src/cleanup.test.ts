import { DATABASE_SIZE_WARN_SHARE, FILE_STORAGE_WARN_SHARE } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { DELETE_BATCH } from "@copypaste/storage/s3";
import { defined, docOneLine } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { createApiRoutes } from "./api-routes.ts";
import { clipRow, fileRow } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import {
  TEST_DATABASE_SIZE_LIMIT_BYTES,
  TEST_FILE_STORAGE_LIMIT_BYTES,
  testDeps,
} from "./test/test-deps.ts";

vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));

const { OBJECT_BATCH, TIME_BUDGET_MS } = await import("./cleanup.ts");
const { FAILED_DELETE_DELAY_S } = await import("./queued-objects.ts");

const deps = testDeps();
const { runCleanup } = createApiRoutes(deps);
const run = (auth?: string) =>
  runCleanup(
    new Request("http://test/api/cron/cleanup", { headers: auth ? { authorization: auth } : {} }),
    { params: Promise.resolve({}), route: "/api/cron/cleanup" },
  );
const NOW = Date.parse("2026-06-01T00:00:00.000Z");
const PAST = new Date(NOW - 60_000);
/** Queues `count` objects for deletion, due at `due`. */
const queue = (count: number, due = PAST) => {
  for (let i = 0; i < count; i++) world.queuedObjects.set(`obj-${i}`, due);
};
let logged: MockInstance<Console["info"]>;

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ now: NOW });
  deps.cronSecret = () => "s3cret";
  logged = vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("GET /api/cron/cleanup", () => {
  it("requires the cron secret", async () => {
    for (const auth of [undefined, "Bearer wrong"]) {
      const res = await run(auth);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
    expect(world.claims).toEqual([]);
  });

  it("refuses a wrong secret of any bytes, however long, without failing", async () => {
    // As many characters as "s3cret", but more bytes once encoded.
    expect((await run("Bearer éééééé")).status).toBe(401);
    expect((await run("Bearer s3cret and more")).status).toBe(401);
  });

  it("fails closed when no secret is configured", async () => {
    deps.cronSecret = () => null;
    expect((await run("Bearer ")).status).toBe(401);
  });

  it("deletes the expired clip and drains the storage queue in batches", async () => {
    world.current = clipRow({ expires_at: PAST.toISOString(), clip_files: [fileRow()] });
    queue(2 * OBJECT_BATCH + 499);
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toEqual({
      expiredClips: 1,
      forgottenObjects: 2 * OBJECT_BATCH + 500,
      failedObjects: 0,
      pendingObjects: 0,
      durationMs: 0,
      databaseBytes: 100_000,
      fileStorageBytes: 4_000,
    });
    expect(world.current).toBeNull();
    expect(world.deletedObjects.map((d) => d.keys.length)).toEqual([
      OBJECT_BATCH,
      OBJECT_BATCH,
      500,
    ]);
    // A short batch was the last: no lookup after it.
    expect(world.claims).toEqual([OBJECT_BATCH, OBJECT_BATCH, OBJECT_BATCH]);
    expect(world.queuedObjects.size).toBe(0);
    const line = JSON.parse(defined(logged.mock.calls[0])[0] as string);
    expect(line).toMatchObject({
      "event.name": "cleanup",
      "cleanup.expired_clips": 1,
      "cleanup.forgotten_objects": 2 * OBJECT_BATCH + 500,
      "cleanup.failed_objects": 0,
      "cleanup.pending_objects": 0,
      "cleanup.duration_ms": 0,
      "cleanup.database_bytes": 100_000,
      "cleanup.file_storage_bytes": 4_000,
    });
  });

  it("claims, deletes and forgets only objects no other write holds, leaving that one queued", async () => {
    queue(3);
    world.heldObjects.add("obj-1");
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toMatchObject({ forgottenObjects: 2 });
    expect(world.deletedObjects.flatMap((d) => d.keys)).toEqual(["obj-0", "obj-2"]);
    expect([...world.queuedObjects.keys()]).toEqual(["obj-1"]);
    expect([...world.claimedObjects]).toEqual([]);
  });

  it("counts only the objects it forgot, leaving one held after its claim queued", async () => {
    queue(3);
    world.heldAtForget.add("obj-1");
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toMatchObject({ forgottenObjects: 2 });
    expect(world.deletedObjects.flatMap((d) => d.keys)).toEqual(["obj-0", "obj-1", "obj-2"]);
    expect([...world.queuedObjects.keys()]).toEqual(["obj-1"]);
  });

  it("leaves the queue as it is on a host that runs without a file store", async () => {
    world.hasFileStore = false;
    world.current = clipRow({ expires_at: PAST.toISOString(), clip_files: [fileRow()] });
    queue(3);
    const queued = new Map(world.queuedObjects);
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toMatchObject({ expiredClips: 1, forgottenObjects: 0, failedObjects: 0 });
    expect(body.pendingObjects).toBeGreaterThanOrEqual(3);
    expect(world.claims).toEqual([]);
    expect(world.deletedObjects).toEqual([]);
    for (const [key, due] of queued) expect(world.queuedObjects.get(key)).toEqual(due);
  });

  it("puts off an object storage couldn't delete, deleting and forgetting the rest", async () => {
    queue(3);
    world.undeletable.add("obj-1");
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toMatchObject({ forgottenObjects: 2, failedObjects: 1, pendingObjects: 0 });
    expect([...world.queuedObjects]).toEqual([
      ["obj-1", new Date(NOW + FAILED_DELETE_DELAY_S * 1000)],
    ]);
    const line = JSON.parse(defined(logged.mock.calls[0])[0] as string);
    expect(line).toMatchObject({ "cleanup.failed_objects": 1, "cleanup.pending_objects": 0 });
  });

  it("goes on past a whole batch storage couldn't delete, never claiming one twice", async () => {
    queue(OBJECT_BATCH + 5);
    for (let i = 0; i < OBJECT_BATCH; i++) world.undeletable.add(`obj-${i}`);
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toMatchObject({ forgottenObjects: 5, failedObjects: OBJECT_BATCH });
    expect(world.deletedObjects.map((d) => d.keys.length)).toEqual([OBJECT_BATCH, 5]);
    expect(world.queuedObjects.size).toBe(OBJECT_BATCH);
  });

  it("keeps a clip still live, and deletes no object before it is due", async () => {
    const live = clipRow({ expires_at: new Date(NOW + 60_000).toISOString() });
    world.current = live;
    queue(1, new Date(NOW + 1));
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toEqual({
      expiredClips: 0,
      forgottenObjects: 0,
      failedObjects: 0,
      pendingObjects: 0,
      durationMs: 0,
      databaseBytes: 100_000,
      fileStorageBytes: 4_000,
    });
    expect(world.current).toEqual(live);
    expect(world.deletedObjects).toEqual([]);
    expect(world.queuedObjects.size).toBe(1);
  });

  it("warns of no size on a site that sets no limit", async () => {
    world.databaseBytes = Number.MAX_SAFE_INTEGER;
    world.fileStorageBytes = Number.MAX_SAFE_INTEGER;
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const unlimited = createApiRoutes(
      testDeps({
        cronSecret: () => "s3cret",
        databaseSizeLimitBytes: () => null,
        fileStorageLimitBytes: () => null,
      }),
    );
    const res = await unlimited.runCleanup(
      new Request("http://test/api/cron/cleanup", { headers: { authorization: "Bearer s3cret" } }),
      { params: Promise.resolve({}), route: "/api/cron/cleanup" },
    );
    expect(await res.json()).toMatchObject({
      databaseBytes: Number.MAX_SAFE_INTEGER,
      fileStorageBytes: Number.MAX_SAFE_INTEGER,
    });
    expect(warned).not.toHaveBeenCalled();
  });

  it.each([
    ["starts a batch one millisecond before its time is spent", TIME_BUDGET_MS - 1, 1],
    ["starts no batch once its time is spent", TIME_BUDGET_MS, 0],
  ])("%s", async (_case, spent, forgottenObjects) => {
    queue(1);
    // The clip cleanup, which runs first, takes the time.
    world.beforeWrite = () => vi.advanceTimersByTime(spent);
    const body = await (await run("Bearer s3cret")).json();
    expect(body).toMatchObject({
      expiredClips: 0,
      forgottenObjects,
      pendingObjects: 1 - forgottenObjects,
      durationMs: spent,
    });
    expect(world.queuedObjects.size).toBe(1 - forgottenObjects);
  });

  describe("the database's size", () => {
    const WARN_AT = TEST_DATABASE_SIZE_LIMIT_BYTES * DATABASE_SIZE_WARN_SHARE;
    let warned: MockInstance<Console["warn"]>;
    beforeEach(() => {
      warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    it("warns once the database holds its share of the limit", async () => {
      world.databaseBytes = WARN_AT;
      expect(await (await run("Bearer s3cret")).json()).toMatchObject({ databaseBytes: WARN_AT });
      expect(warned).toHaveBeenCalledTimes(1);
      const line = JSON.parse(defined(warned.mock.calls[0])[0] as string);
      expect(line).toMatchObject({
        "event.name": "database_near_limit",
        level: "warn",
        message: "The database nears its size limit; at 90% of it no new clip is made",
        "cleanup.database_bytes": WARN_AT,
        "cleanup.database_limit_bytes": TEST_DATABASE_SIZE_LIMIT_BYTES,
      });
    });

    it("says nothing a byte below it", async () => {
      world.databaseBytes = WARN_AT - 1;
      await run("Bearer s3cret");
      expect(warned).not.toHaveBeenCalled();
    });
  });

  describe("the files' size", () => {
    const WARN_AT = TEST_FILE_STORAGE_LIMIT_BYTES * FILE_STORAGE_WARN_SHARE;
    let warned: MockInstance<Console["warn"]>;
    beforeEach(() => {
      warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    it("warns once the site's files hold their share of the limit", async () => {
      world.fileStorageBytes = WARN_AT;
      expect(await (await run("Bearer s3cret")).json()).toMatchObject({
        fileStorageBytes: WARN_AT,
      });
      expect(warned).toHaveBeenCalledTimes(1);
      const line = JSON.parse(defined(warned.mock.calls[0])[0] as string);
      expect(line).toMatchObject({
        "event.name": "file_storage_near_limit",
        level: "warn",
        message: "The site's files near their storage limit; past it every upload is refused",
        "cleanup.file_storage_bytes": WARN_AT,
        "cleanup.file_storage_limit_bytes": TEST_FILE_STORAGE_LIMIT_BYTES,
      });
    });

    it("says nothing a byte below it", async () => {
      world.fileStorageBytes = WARN_AT - 1;
      await run("Bearer s3cret");
      expect(warned).not.toHaveBeenCalled();
    });

    it("asks for no size, and reports none, on a site with no file store", async () => {
      world.hasFileStore = false;
      world.fileStorageBytes = WARN_AT;
      expect(await (await run("Bearer s3cret")).json()).toMatchObject({ fileStorageBytes: 0 });
      expect(world.fileStorageAsked).toBe(0);
      expect(warned).not.toHaveBeenCalled();
    });
  });
});

describe("docs/operations.md", () => {
  it.each([
    `up to ${DELETE_BATCH.toLocaleString("en-US")} a request`,
    `put off for ${FAILED_DELETE_DELAY_S / 3600} hour behind the rest`,
  ])("states %j as the code has it", (fact) => {
    expect(docOneLine("docs/operations.md")).toContain(fact);
  });
});
