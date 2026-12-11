import { generateKeyPairSync } from "node:crypto";
import { withoutFiles } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { signingKeyFrom } from "@copypaste/protocol/server";
import type { LiveSync } from "../live-sync/live-sync.ts";
import type { ServerDeps } from "../server-deps.ts";
import { world } from "./clip-route-state.ts";
import { storageDouble } from "./storage-double.ts";
import { testLog } from "./test-log.ts";

/** The database size a route test's cleanup warns near: unlike Supabase Free's. */
export const TEST_DATABASE_SIZE_LIMIT_BYTES = 1_000_000;
/** What the test site's files may hold together: room for many of its largest files. */
export const TEST_FILE_STORAGE_LIMIT_BYTES = 1_000_000_000;

/** The topic secret `testLiveSync` keys channels with. */
const TEST_TOPIC_SECRET = "s".repeat(32);

/**
 * Live sync on a signing key of its own, made for each call, and `TEST_TOPIC_SECRET`; its
 * realtime server refuses every announcement, which route tests replace (`announceDoubles`).
 */
export function testLiveSync(): LiveSync {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const signingKey = signingKeyFrom({ ...privateKey.export({ format: "jwk" }), kid: "k" });
  return {
    signingKey: () => signingKey,
    topicSecret: () => TEST_TOPIC_SECRET,
    driver: () => ({
      broadcast: () => Promise.reject(new Error("A route test announces through its doubles")),
    }),
  };
}

/**
 * The API's dependencies in a route test: the file store recording in `world` (none while
 * `world.hasFileStore` is false), no live sync, no cron secret, `TEST_SITE_LIMITS` (without files
 * while it has no store), a database
 * of `TEST_DATABASE_SIZE_LIMIT_BYTES` and files of `TEST_FILE_STORAGE_LIMIT_BYTES`, the budgets
 * `world.addressBudgets` holds each address to (none unless a test sets them), the API's own
 * log, and work after the response run at once.
 * The database is reached only through @copypaste/db's doubles (`dbDoubles`), which take the
 * driver and ignore it.
 */
export function testDeps(overrides: Partial<ServerDeps> = {}): ServerDeps {
  return {
    db: () => ({
      call: () => Promise.reject(new Error("A route test reaches the database through dbDoubles")),
    }),
    storage: storageDouble,
    liveSync: () => null,
    cronSecret: () => null,
    siteLimits: () => (world.hasFileStore ? TEST_SITE_LIMITS : withoutFiles(TEST_SITE_LIMITS)),
    databaseSizeLimitBytes: () => TEST_DATABASE_SIZE_LIMIT_BYTES,
    fileStorageLimitBytes: () => TEST_FILE_STORAGE_LIMIT_BYTES,
    addressBudgets: () => world.addressBudgets,
    log: testLog,
    after: (task) => void task(),
    ...overrides,
  };
}
