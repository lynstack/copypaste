import { copyPathOf, uploadPathOf } from "@copypaste/core/files";
import {
  COPY_LANDS_WITHIN_SECONDS,
  KDF_ITERATIONS,
  UPLOAD_CONFIRM_SECONDS,
  UPLOAD_LANDS_WITHIN_SECONDS,
} from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { PGlite, type PGliteInterface } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { DB_SCHEMA, type ClipFileRow } from "../src/database.ts";
import { MIGRATION_FILES, upSql } from "../src/migration-files.ts";

/**
 * Every migration applied to an in-memory Postgres (PGlite), to check what the SQL computes.
 *
 * PGlite is plain Postgres in one session, so the first migration makes the stand-ins of the parts
 * of Supabase the others name, as on the standalone setup. What depends on Supabase
 * itself (its grants, RLS, Realtime's policies, pg_cron) or on two sessions (row locks) is tested
 * against the local stack instead (`pnpm test:db`, integration/).
 */

/** A fresh database with every migration; the tests name its tables unqualified, in `DB_SCHEMA`. */
async function migratedDb(): Promise<PGlite> {
  const db = new PGlite();
  for (const file of MIGRATION_FILES) await db.exec(upSql(file));
  await db.exec(`set search_path to ${DB_SCHEMA}`);
  return db;
}

// Booting Postgres in WASM is slow work; on a busy machine it can take many seconds.
const WASM_HOOK_TIMEOUT_MS = 60_000;

let current: PGliteInterface | null = null;
/** Whether each test runs in a transaction of its own (`setupMigratedDb`). */
let inTransaction = true;

function active(): PGliteInterface {
  if (!current) throw new Error("No database: call setupMigratedDb() at the top of the test file");
  return current;
}

/**
 * Gives each test the migrated database as the file's migrations left it: the file migrates
 * once, and each test runs in a transaction rolled back after it, so `now()` holds for the whole
 * test. Cloning the database for each test cost about 400 ms; a rollback costs a millisecond.
 */
export function setupMigratedDb() {
  beforeAll(async () => {
    current = await migratedDb();
    inTransaction = true;
  }, WASM_HOOK_TIMEOUT_MS);
  afterAll(closeDb);
  beforeEach(() => active().exec("begin"));
  afterEach(() => active().exec("rollback"));
}

/**
 * Gives each test the migrated database with each statement its own transaction, as a server's
 * requests are, so `now()` moves on between them as it does there: a clip deleted and made again
 * is made at another time. Every table in `DB_SCHEMA` is emptied after each test, as `role` the
 * test's statements run as (null: the owner) finds it again.
 */
export function setupMigratedDbPerStatement(role: string | null = null) {
  const asRole = role === null ? "" : `set role ${role};`;
  beforeAll(async () => {
    current = await migratedDb();
    inTransaction = false;
    await current.exec(asRole);
  }, WASM_HOOK_TIMEOUT_MS);
  afterAll(closeDb);
  afterEach(async () => {
    const { rows } = await active().query<{ name: string }>(
      "select tablename as name from pg_tables where schemaname = $1",
      [DB_SCHEMA],
    );
    const tables = rows.map(({ name }) => `${DB_SCHEMA}.${name}`).join(", ");
    await active().exec(`reset role; truncate ${tables} cascade; ${asRole}`);
  });
}

async function closeDb() {
  await current?.close();
  current = null;
}

/**
 * Runs one statement as if on its own: an error undoes it alone, as outside a transaction, and
 * leaves the test's transaction usable for the next. With no test transaction, it is on its own.
 */
async function alone<T>(run: (db: PGliteInterface) => Promise<T>): Promise<T> {
  const database = active();
  if (!inTransaction) return run(database);
  await database.exec("savepoint statement");
  try {
    const result = await run(database);
    await database.exec("release savepoint statement");
    return result;
  } catch (err) {
    await database.exec("rollback to savepoint statement; release savepoint statement");
    throw err;
  }
}

/**
 * Stops `clock_timestamp()` at `at` for the rest of the test: PGlite reads the JavaScript clock.
 * `now()` stays the test transaction's start, so `at` later than it tells the two apart.
 */
export function freezeDbClock(at: Date) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at);
}

/** The current test's database. */
/**
 * The columns an encrypted clip's key sets, under a passphrase (`KDF_ITERATIONS`), for an
 * `update clips set` that encrypts a clip directly; its salt is the test's own.
 */
export const UNDER_PASSPHRASE = `encrypted = true, key_check = 'check', key_kind = 'passphrase',
  kdf_iterations = ${KDF_ITERATIONS}`;

export const db = {
  query: <T>(sql: string, params?: unknown[]) => alone((d) => d.query<T>(sql, params)),
  exec: (sql: string) => alone((d) => d.exec(sql)),
};

/** The query's first row, or undefined when it returned none. */
export async function maybeOne<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  const { rows } = await db.query<T>(sql, params);
  return rows[0];
}

/** The query's first row; fails the test when it returned none. */
export async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const row = await maybeOne<T>(sql, params);
  if (row === undefined) throw new Error("The query returned no row");
  return row;
}

/**
 * Makes a clip expiring at `expiresAt` (SQL); null keeps it while in use for `keptDays`, the test
 * site's by default.
 */
export async function createClip(
  expiresAt: string | null = "now() + interval '15 minutes'",
  keptDays = TEST_SITE_LIMITS.keptWhileUsedDays,
) {
  const row = await one<{ id: string }>(
    `insert into clips (slug, owner_token_hash, expires_at, kept_days)
     values ('c-' || substr(md5(random()::text), 1, 8), 'hash', ${expiresAt ?? "null"},
             ${expiresAt === null ? keptDays : "null"})
     returning id`,
  );
  return row.id;
}

/**
 * Adds a file row registered `age` ago (an interval), to be confirmed by `confirmBy` (an SQL
 * expression; by default the deadline the API gives it, `UPLOAD_CONFIRM_SECONDS` after then).
 */
/** Days a confirmed file lasts in these tests: the test site's. */
export const FILE_DAYS = TEST_SITE_LIMITS.fileLifetimeDays;

export async function addFile(
  clipId: string,
  opts: {
    uploaded?: boolean;
    age?: string;
    confirmBy?: string;
    expiresAt?: string;
    /** In bytes; 10 by default. */
    size?: number;
  } = {},
) {
  const registered = "now() - $3::interval";
  const confirmBy =
    opts.confirmBy ?? `${registered} + interval '${UPLOAD_CONFIRM_SECONDS} seconds'`;
  const expiresAt =
    opts.expiresAt ??
    `case when $2 then ${registered} + interval '${TEST_SITE_LIMITS.fileLifetimeDays} days' end`;
  const file = await one<{ id: string; storage_path: string; confirm_by: string }>(
    `insert into clip_files
       (clip_id, storage_path, name, mime, size, uploaded, created_at, confirm_by, expires_at)
     values ($1::uuid, $1::text || '/' || gen_random_uuid(), 'f', 'text/plain', $4, $2,
             ${registered}, ${confirmBy}, ${expiresAt})
     returning id, storage_path, confirm_by`,
    [clipId, opts.uploaded ?? true, opts.age ?? "0 seconds", opts.size ?? 10],
  );
  // A pending upload's object is queued until it can no longer land, as its registration does.
  if (opts.uploaded === false) {
    await db.query(
      `insert into storage_gc (storage_path, delete_after, size)
       values ($1, $2::timestamptz + $3::interval, $4)`,
      [uploadPathOf(file.storage_path), file.confirm_by, UPLOAD_WINDOW, opts.size ?? 10],
    );
  }
  return { id: file.id, storage_path: file.storage_path };
}

/** How long a copy may take to land, as the API passes it (`p_copy_window`). */
export const COPY_WINDOW = `${COPY_LANDS_WITHIN_SECONDS} seconds`;
/** How long past its deadline an upload may land, as the API passes it (`p_upload_window`). */
export const UPLOAD_WINDOW = `${UPLOAD_LANDS_WITHIN_SECONDS} seconds`;
/** When the object of an upload registered now is deleted (SQL), whatever happens to the file. */
export const UPLOAD_OBJECT_DUE = `now() + interval '30 minutes' + interval '${UPLOAD_WINDOW}'`;

/**
 * Starts a confirmation of the upload `fileId` as the API does
 * (begin_clip_file_copy_as_authorized): its result, and the key of the copy it queued
 * (`copyPathOf`), for confirm_clip_file_as_authorized.
 */
export async function beginCopy(clipId: string, fileId: string, burnAfterRead = false) {
  const row = await maybeOne<{ storage_path: string }>(
    "select storage_path from clip_files where id = $1",
    [fileId],
  );
  const copyPath = copyPathOf(row?.storage_path ?? `${clipId}/${fileId}`, crypto.randomUUID());
  const { result } = await one<{ result: string }>(
    "select copypaste.begin_clip_file_copy_as_authorized($1, $2, $3, $4, $5) as result",
    [clipId, burnAfterRead, fileId, copyPath, COPY_WINDOW],
  );
  return { result, copyPath };
}

/**
 * Confirms the upload `fileId` as the API does: begins its copy and, unless that is refused,
 * confirms it at the copy's key with `size` bytes and `days`. Answers the confirmation's result,
 * or `{ status }` with the begin's refusal ("gone", "changed", "expired").
 */
export async function confirmUpload(
  clipId: string,
  fileId: string,
  { burnAfterRead = false, size = 10, days = FILE_DAYS } = {},
) {
  const { result, copyPath } = await beginCopy(clipId, fileId, burnAfterRead);
  if (result !== "ok" && result !== "confirmed") return { status: result };
  const { r } = await one<{ r: { status: string; file?: ClipFileRow; version?: number } }>(
    "select copypaste.confirm_clip_file_as_authorized($1, $2, $3, $4, $5, $6) as r",
    [clipId, burnAfterRead, fileId, copyPath, size, days],
  );
  return r;
}

/**
 * Makes a plain clip named `slug` through create_clip, as the API does, under `key` (null: none):
 * its row, or null when the name is taken.
 */
export async function createClipAs(slug: string, key: string | null) {
  const { made } = await one<{ made: { id: string; version: number } | null }>(
    `select copypaste.create_clip($1, '', null, null, null, false, null, null, null, null, false,
       'hash', now() + interval '15 minutes', $2) as made`,
    [slug, key],
  );
  return made;
}

/**
 * Changes the clip through update_clip_at_version, as the API does, over `version`, under `key`
 * (null: none): the clip as changed, without its text, or null when it moved past `version`.
 */
export async function updateClipAt(
  clipId: string,
  version: number,
  change: Record<string, unknown>,
  key: string | null = null,
) {
  const { changed } = await one<{ changed: Record<string, unknown> | null }>(
    "select copypaste.update_clip_at_version($1, $2, $3::jsonb, $4) as changed",
    [clipId, version, JSON.stringify(change), key],
  );
  return changed;
}

/**
 * Registers an upload of `clipId` at `<clipId>/<fileId>` through register_clip_file_as_authorized,
 * as the API sends it unless told otherwise: authorized on a clip without burn-after-read, its
 * link valid for 15 minutes, to be confirmed within 30 (SQL expressions), its object queued
 * `UPLOAD_WINDOW` past that, under no key.
 */
export async function registerFile(
  clipId: string,
  opts: {
    fileId?: string;
    burnAfterRead?: boolean;
    maxFiles?: number;
    /** What the store may hold of the site's files (`file_storage_bytes`); by default, ample. */
    maxStoredBytes?: number;
    salt?: string | null;
    key?: string | null;
    linkWindow?: string;
    confirmBy?: string;
  } = {},
) {
  const { fileId = crypto.randomUUID(), maxFiles = 2, salt = null, key = null } = opts;
  const { result } = await one<{ result: string }>(
    `select copypaste.register_clip_file_as_authorized($1::uuid, $2, $3::uuid,
       $1::text || '/' || $3::text, $1::text || '/' || $3::text || '.upload', 'n', 'text/plain', 5,
       $4, $5::interval,
       ${opts.confirmBy ?? "now() + interval '30 minutes'"}, $9::interval, $6, $8,
       $7::uuid) as result`,
    [
      clipId,
      opts.burnAfterRead ?? false,
      fileId,
      maxFiles,
      opts.linkWindow ?? "15 minutes",
      salt,
      key,
      opts.maxStoredBytes ?? 1_000_000_000_000,
      UPLOAD_WINDOW,
    ],
  );
  return result;
}

/**
 * Whether the object at `path` is queued for deletion exactly at `at`, an SQL expression read in
 * the test's transaction; null when it isn't queued at all.
 */
export const dueAt = (path: string, at: string) =>
  one<{ due: boolean | null }>(
    `select (select delete_after from storage_gc where storage_path = $1) = (${at}) as due`,
    [path],
  ).then((r) => r.due);

export const queued = async (path: string) =>
  maybeOne<{ delete_after: string }>(
    "select delete_after from storage_gc where storage_path = $1",
    [path],
  );

/** An `Idempotency-Key` the tests send. */
export const REQUEST_KEY = "66666666-6666-4666-8666-666666666666";

type KeptRequest = { clip_id: string; version: number | null; answer: unknown; hours: number };

/** The request kept under `key`, with how many hours from now it is kept for. */
export const keptRequest = (key = REQUEST_KEY) =>
  maybeOne<KeptRequest>(
    `select clip_id, version, answer,
       round(extract(epoch from expires_at - now()) / 3600)::int as hours
     from clip_requests where idempotency_key = $1`,
    [key],
  );
