import { execFileSync } from "node:child_process";
import { resolveBinary } from "dbmate";
import postgres from "postgres";
import { afterEach, describe, expect, it } from "vitest";
import { freshDatabaseUrl } from "./live-db.ts";
import { dbmateEnv, migrateArgs, migrateDatabase, MIGRATIONS_TABLE } from "../src/migrate.ts";
import { MIGRATION_FILES } from "../src/migration-files.ts";

// A fresh database (`freshDatabaseUrl`) has none of Supabase's schemas, and the server runs
// pg_cron for another database: the migrations apply over the stand-ins of 0000.

const clients: postgres.Sql[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.end()));
});

const client = (url: string) => {
  const made = postgres(url, { max: 1, onnotice: () => {} });
  clients.push(made);
  return made;
};

/** The version dbmate records for each migration: its file name's leading digits. */
const VERSIONS = MIGRATION_FILES.map((file) => file.split("_")[0]);

describe("migrateDatabase on Postgres", () => {
  it("applies each migration once when two runs start together", async () => {
    const url = await freshDatabaseUrl();

    await Promise.all([migrateDatabase(url), migrateDatabase(url)]);

    const sql = client(url);
    const rows = await sql.unsafe<{ version: string }[]>(
      `select version from ${MIGRATIONS_TABLE} order by version`,
    );
    expect(rows.map((row) => row.version)).toEqual(VERSIONS);
    const [clip] = await sql<{ id: string | null }[]>`
      select (copypaste.create_clip('it-standalone', '', null, null, null, false, null, null,
        null, false, 'hash', now() + interval '15 minutes', null)) ->> 'id' as id`;
    expect(clip?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("records each job in the stand-in where the server runs pg_cron elsewhere", async () => {
    const url = await freshDatabaseUrl();
    await migrateDatabase(url);
    const jobs = await client(url).unsafe<{ name: string }[]>(
      "select name from cron.job order by name",
    );
    expect(jobs.map((job) => job.name)).toEqual(["copypaste-reclaim-expired", "copypaste-vacuum"]);
  });

  // A release older than the one that migrated it must not run on it. Nothing is pending, so
  // `migrate` alone would pass: only the check refuses (that it then migrates nothing is
  // migrate.test.ts's).
  it("refuses a database holding a migration these files lack", async () => {
    const url = await freshDatabaseUrl();
    await migrateDatabase(url);
    await client(url).unsafe(`insert into ${MIGRATIONS_TABLE} (version) values ('9999')`);
    await expect(migrateDatabase(url)).rejects.toThrow("dbmate stopped (2)");
  });

  // The check refuses it first; that `migrate`, not `up`, would too is migrate.test.ts's (its
  // arguments).
  it("refuses a database the URL misnames, making none", async () => {
    const url = new URL(await freshDatabaseUrl());
    const missing = `${url.pathname.slice(1)}_missing`;
    url.pathname = `/${missing}`;
    await expect(migrateDatabase(url.href)).rejects.toThrow("dbmate stopped (");
    const made = await client(await freshDatabaseUrl()).unsafe(
      `select 1 from pg_database where datname = '${missing}'`,
    );
    expect(made.length).toBe(0);
  });

  it("refuses to undo a migration, leaving it recorded", async () => {
    const url = await freshDatabaseUrl();
    await migrateDatabase(url);
    // The same options as `migrate`, its command and flag aside.
    const options = migrateArgs().slice(0, migrateArgs().indexOf("migrate"));
    const rollback = () =>
      execFileSync(resolveBinary(), [...options, "rollback"], {
        env: dbmateEnv(url),
        stdio: "pipe",
      });
    expect(rollback).toThrow("CopyPaste migrations are forward only");
    const rows = await client(url).unsafe(`select 1 from ${MIGRATIONS_TABLE}`);
    expect(rows.length).toBe(VERSIONS.length);
  });
});
