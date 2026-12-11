import { describe, expect, it } from "vitest";
import { db, one, setupMigratedDbPerStatement } from "./test-db.ts";
import { DB_SCHEMA } from "../src/database.ts";

// Each statement on its own, as pg_cron runs a job: VACUUM refuses to run in a transaction.
setupMigratedDbPerStatement();

/** The file each table of the schema is stored in, by the table's name: another once rewritten. */
async function tableFiles(): Promise<Map<string, number>> {
  const { rows } = await db.query<{ name: string; file: number }>(
    `select relname as name, pg_relation_filenode(oid)::int as file from pg_class
     where relnamespace = $1::regnamespace and relkind = 'r'`,
    [DB_SCHEMA],
  );
  return new Map(rows.map(({ name, file }) => [name, file]));
}

describe("the nightly vacuum", () => {
  // A table a later migration makes is named here until that migration adds it to the job.
  it("writes every table of the schema anew, as one statement", async () => {
    const { command } = await one<{ command: string }>(
      "select command from cron.job where name = 'copypaste-vacuum'",
    );
    const before = await tableFiles();

    await db.query(command);

    const after = await tableFiles();
    const left = [...before].filter(([name, file]) => after.get(name) === file);
    expect(left.map(([name]) => name)).toEqual([]);
  });
});
