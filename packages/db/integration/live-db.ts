import { localStack } from "@copypaste/local-stack";
import postgres from "postgres";
import { afterAll, afterEach } from "vitest";

/**
 * The local Supabase stack's database (`pnpm stack:up supabase`, its migrations applied), for
 * what PGlite, one session with stand-ins of Supabase's parts, can't show: two transactions
 * contending for a row, and Supabase's own roles, grants, RLS and Realtime. Tests here commit,
 * so each deletes what it made.
 */
export const DB_URL = localStack("supabase").adminDbUrl;

export const sql = postgres(DB_URL, { max: 8, onnotice: () => {} });

const made: string[] = [];
/** Sessions not yet committed or rolled back: a failed test leaves its own open. */
const open = new Set<postgres.ReservedSql>();

afterEach(async () => {
  for (const run of open) {
    await run.unsafe("rollback").catch(() => {});
    run.release();
  }
  open.clear();
  if (made.length > 0) {
    await sql`delete from copypaste.clips where id = any(${made}::uuid[])`;
    // Their files' objects, queued by the deletion, and any a test queued under the clip.
    const prefixes = made.map((id) => `${id}/%`);
    await sql`delete from copypaste.storage_gc where storage_path like any(${prefixes}::text[])`;
  }
  made.length = 0;
});

/**
 * Makes a clip under a fresh name through create_clip, deleted after the test, and gives its
 * id; `expiresAt` an SQL timestamp expression, "null" keeping it while in use for `keptDays`.
 */
export async function makeClip(
  opts: { burnAfterRead?: boolean; expiresAt?: string; keptDays?: number } = {},
): Promise<string> {
  const slug = `it-${crypto.randomUUID()}`;
  const [row] = await sql<{ id: string }[]>`
    select (copypaste.create_clip(
      ${slug}, '', null, null, null, false, null, null, null, null,
      ${opts.burnAfterRead ?? false},
      'hash', ${sql.unsafe(opts.expiresAt ?? "now() + interval '15 minutes'")}, null,
      ${opts.keptDays ?? null}::int
    )) ->> 'id' as id`;
  if (!row) throw new Error("create_clip made no clip");
  made.push(row.id);
  return row.id;
}

/** A connection of its own, in a transaction left open until `commit` or `rollback`. */
export type Session = {
  pid: number;
  run: postgres.ReservedSql;
  commit: () => Promise<void>;
  rollback: () => Promise<void>;
};

/** Opens a connection of its own and begins a transaction on it. */
export async function session(): Promise<Session> {
  const run = await sql.reserve();
  const [row] = await run<{ pid: number }[]>`select pg_backend_pid() as pid`;
  if (!row) throw new Error("No backend pid");
  await run.unsafe("begin");
  open.add(run);
  const end = async (statement: "commit" | "rollback") => {
    open.delete(run);
    await run.unsafe(statement);
    run.release();
  };
  return { pid: row.pid, run, commit: () => end("commit"), rollback: () => end("rollback") };
}

/**
 * Runs `body` in a transaction of its own in which a statement waiting on a lock fails within
 * two seconds rather than hangs: for a sweep that must pass over rows another transaction holds.
 */
export function withoutWaiting<T>(body: (tx: postgres.TransactionSql) => Promise<T>) {
  return sql.begin(async (tx) => {
    await tx`set local lock_timeout = '2s'`;
    return body(tx);
  });
}

/** How long a statement may take to start waiting on a lock before the test calls it free. */
const LOCK_WAIT_DEADLINE_MS = 10_000;

/**
 * Resolves once the backend `pid` waits on a lock, which another transaction holds; fails past
 * `LOCK_WAIT_DEADLINE_MS`, or when `pending` settles first, so a statement that took no lock
 * fails here rather than racing on.
 */
export async function waitsOnLock(pid: number, pending: Promise<unknown>): Promise<void> {
  let settled = false;
  void pending.then(
    () => (settled = true),
    () => (settled = true),
  );
  const deadline = Date.now() + LOCK_WAIT_DEADLINE_MS;
  while (Date.now() < deadline) {
    const [row] = await sql<{ waiting: boolean }[]>`
      select wait_event_type = 'Lock' as waiting from pg_stat_activity where pid = ${pid}`;
    if (row?.waiting) return;
    if (settled) throw new Error("The statement finished without waiting on the lock");
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`Backend ${pid} never waited on a lock`);
}

/** The databases `freshDatabaseUrl` made, dropped before the client that made them ends. */
const fresh: string[] = [];

afterAll(async () => {
  for (const name of fresh.splice(0)) {
    await sql.unsafe(`drop database if exists ${name} with (force)`);
  }
  await sql.end();
});

/**
 * The URL of a database of its own on the local stack's server, made fresh, as a standalone
 * setup's is: none of Supabase's schemas. Dropped after the file's tests, with any connection
 * still open to it.
 */
export async function freshDatabaseUrl(): Promise<string> {
  const name = `standalone_${crypto.randomUUID().replaceAll("-", "")}`;
  await sql.unsafe(`create database ${name}`);
  fresh.push(name);
  const url = new URL(DB_URL);
  url.pathname = `/${name}`;
  return url.href;
}
