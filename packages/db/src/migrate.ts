// @copypaste/db/migrations: brings a database to the migrations with dbmate, a Supabase
// project's (as its `postgres`) and a plain Postgres's (as a superuser) alike.
import { spawn, type StdioOptions } from "node:child_process";
import { devNull } from "node:os";
import { resolveBinary } from "dbmate";
import { MIGRATIONS_DIR } from "./migration-files.ts";

/** Where the migrations applied are recorded, outside `public`, whose tables RLS keeps. */
export const MIGRATIONS_TABLE = "copypaste_migrations.schema_migrations";

/**
 * The options of every dbmate run: these migrations and their table; no .env of the folder it
 * runs in, which the host's own scripts read (dbmate's parser refuses some lines they take); one
 * run at a time (the lock); a wait of up to a minute for the database to take connections; and no
 * schema file written.
 */
const OPTIONS = [
  "--env-file",
  devNull,
  "--migrations-dir",
  MIGRATIONS_DIR,
  "--migrations-table",
  MIGRATIONS_TABLE,
  "--no-dump-schema",
  "--migration-lock",
  "--wait",
];

/**
 * dbmate's arguments to check the database `DATABASE_URL` names holds no migration these files
 * lack: one a newer release applied, which this one must not run on. Not `--quiet`, which fails
 * on a migration pending too.
 */
export const checkArgs = (): string[] => [...OPTIONS, "status", "--strict"];

/**
 * dbmate's arguments to apply to the database `DATABASE_URL` names each migration it hasn't
 * recorded, in order, each in its own transaction, none before one already applied (strict).
 * `migrate`, never `up`: a database misnamed in the URL is refused, not made empty and migrated.
 */
export const migrateArgs = (): string[] => [...OPTIONS, "migrate", "--strict"];

/**
 * `url` as dbmate is to read it, as the app's postgres driver reads it: TLS only where its
 * `sslmode` asks for it (dbmate's own default is to require it).
 */
export function dbmateUrl(url: string): string {
  const parsed = new URL(url);
  if (!parsed.searchParams.has("sslmode")) parsed.searchParams.set("sslmode", "disable");
  return parsed.href;
}

/**
 * dbmate's environment: this process's, which it runs on (PATH, and on Windows SYSTEMROOT), but
 * any DBMATE_* setting, which would change what the options above fix; with the database at
 * `url`, in its environment, not its arguments, which any user of the machine can list.
 */
export function dbmateEnv(url: string): NodeJS.ProcessEnv {
  const env = { ...process.env, DATABASE_URL: dbmateUrl(url) };
  for (const name of Object.keys(env)) {
    if (name.startsWith("DBMATE_")) Reflect.deleteProperty(env, name);
  }
  return env;
}

/** Where a run's output goes: its errors always to this process's, its report when it is asked. */
const REPORTED: StdioOptions = "inherit";
const ERRORS_ALONE: StdioOptions = ["inherit", "ignore", "inherit"];

/**
 * Runs dbmate with `args` on the database at `url`, its output going as `stdio` says; rejects
 * unless it exits with 0.
 */
function runDbmate(args: string[], url: string, stdio: StdioOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const dbmate = spawn(resolveBinary(), args, { stdio, env: dbmateEnv(url) });
    dbmate.on("error", reject);
    dbmate.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`dbmate stopped (${code ?? "a signal"}): it names what failed above`));
    });
  });
}

/**
 * Applies to the database at `url` the migrations it lacks, printing each to stdout as dbmate
 * applies it. Rejects, applying nothing, when the database holds a migration these files lack or
 * doesn't exist; and, applying nothing more, when a migration fails (rolled back) or is older
 * than the last applied.
 */
export async function migrateDatabase(url: string): Promise<void> {
  // The check's report lists every migration; what it refuses goes to stderr.
  await runDbmate(checkArgs(), url, ERRORS_ALONE);
  await runDbmate(migrateArgs(), url, REPORTED);
}
