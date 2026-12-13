import { describe, expect, it } from "vitest";
import { db, setupMigratedDb } from "./test-db.ts";
import { DB_SCHEMA } from "../src/database.ts";

setupMigratedDb();

describe("find_and_count_applied_request", () => {
  // What it reads and counts is tested under its name in 0002's and 0009's tests.
  it("takes the place of find_applied_request, leaving no function by the old name", async () => {
    const { rows } = await db.query<{ name: string }>(
      `select proname as name from pg_proc where pronamespace = $1::regnamespace
       and proname like 'find_%applied_request' order by proname`,
      [DB_SCHEMA],
    );
    expect(rows).toEqual([{ name: "find_and_count_applied_request" }]);
  });
});
