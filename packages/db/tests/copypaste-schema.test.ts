import { LIVE_SYNC_ROLE } from "@copypaste/protocol/claims";
import { describe, expect, it } from "vitest";
import { db, setupMigratedDb } from "./test-db.ts";
import { DB_SCHEMA } from "../src/database.ts";

setupMigratedDb();

/** What the migrations make: a count that moves when one adds or drops a table or function. */
const TABLES = 8;
const FUNCTIONS = 56;

describe("the app's schema", () => {
  it("holds everything the migrations make, leaving public to a host", async () => {
    const { rows } = await db.query<{ schema: string; tables: number; others: number }>(
      `select n.nspname as schema,
         (select count(*)::int from pg_class c
           where c.relnamespace = n.oid and c.relkind = 'r') as tables,
         (select count(*)::int from pg_class c
           where c.relnamespace = n.oid and c.relkind <> 'r') +
         (select count(*)::int from pg_proc p where p.pronamespace = n.oid) as others
       from pg_namespace n where n.nspname in ('public', $1) order by n.nspname`,
      [DB_SCHEMA],
    );
    expect(rows).toEqual([
      // Its indexes and functions, counted in the next test by what may call them.
      { schema: DB_SCHEMA, tables: TABLES, others: expect.any(Number) },
      { schema: "public", tables: 0, others: 0 },
    ]);
  });

  it("keeps row-level security on for every table, with no policy", async () => {
    const { rows } = await db.query<{ name: string; rls: boolean; policies: number }>(
      `select c.relname as name, c.relrowsecurity as rls,
         (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
       from pg_class c where c.relnamespace = $1::regnamespace and c.relkind = 'r'`,
      [DB_SCHEMA],
    );
    expect(rows).toHaveLength(TABLES);
    for (const row of rows) expect(row).toEqual({ name: row.name, rls: true, policies: 0 });
  });

  it("lets only the server call its functions, triggers' included", async () => {
    const { rows } = await db.query<{ fn: string; others: boolean; server: boolean }>(
      `select p.oid::regprocedure::text as fn,
         has_function_privilege('anon', p.oid, 'execute')
           or has_function_privilege('authenticated', p.oid, 'execute')
           or has_function_privilege($2, p.oid, 'execute') as others,
         has_function_privilege('service_role', p.oid, 'execute') as server
       from pg_proc p where p.pronamespace = $1::regnamespace order by 1`,
      [DB_SCHEMA, LIVE_SYNC_ROLE],
    );
    expect(rows).toHaveLength(FUNCTIONS);
    for (const row of rows) expect(row).toEqual({ fn: row.fn, others: false, server: true });
  });

  it("holds one function by each name, so a changed signature leaves no old one callable", async () => {
    const { rows } = await db.query<{ name: string }>(
      `select proname as name from pg_proc where pronamespace = $1::regnamespace
       group by proname having count(*) > 1`,
      [DB_SCHEMA],
    );
    expect(rows).toEqual([]);
  });

  it("names `_as_authorized` exactly the writes checked against the authorized clip", async () => {
    const { rows } = await db.query<{ name: string; authorized: boolean }>(
      `select proname as name,
         'p_burn_after_read' = any (proargnames) and prosrc like '%lock_live_clip%' as authorized
       from pg_proc where pronamespace = $1::regnamespace order by 1`,
      [DB_SCHEMA],
    );
    for (const row of rows) {
      expect(row).toEqual({ name: row.name, authorized: row.name.endsWith("_as_authorized") });
    }
  });

  it("lets only the server use the schema, and gives it a table made there later", async () => {
    await db.exec(`create table ${DB_SCHEMA}.later (id serial)`);
    const { rows } = await db.query<{ role: string; usage: boolean; table: boolean }>(
      `select r as role, has_schema_privilege(r, $1, 'usage') as usage,
         has_table_privilege(r, $2, 'select, insert') and
           has_sequence_privilege(r, $3, 'usage') as table
       from unnest(array['anon', 'authenticated', $4, 'service_role']) r`,
      [DB_SCHEMA, `${DB_SCHEMA}.later`, `${DB_SCHEMA}.later_id_seq`, LIVE_SYNC_ROLE],
    );
    expect(rows).toEqual([
      { role: "anon", usage: false, table: false },
      { role: "authenticated", usage: false, table: false },
      { role: LIVE_SYNC_ROLE, usage: false, table: false },
      { role: "service_role", usage: true, table: true },
    ]);
  });

  it("grants the live-sync token's role nothing but reading and sending on the channels", async () => {
    const { rows } = await db.query<{ held: string }>(
      `select n.nspname || '.' || c.relname || ': ' || p as held
       from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references',
           'trigger']) p
       where c.relkind in ('r', 'p', 'v') and has_table_privilege($1, c.oid, p)
         and n.nspname not in ('pg_catalog', 'information_schema')
       order by 1`,
      [LIVE_SYNC_ROLE],
    );
    expect(rows.map((row) => row.held)).toEqual([
      "realtime.messages: insert",
      "realtime.messages: select",
    ]);
  });

  it("gives the live-sync token's role use of no schema but realtime and public", async () => {
    const { rows } = await db.query<{ schema: string }>(
      `select nspname as schema from pg_namespace
       where (has_schema_privilege($1, oid, 'usage') or has_schema_privilege($1, oid, 'create'))
         and nspname <> 'information_schema' and nspname not like 'pg\\_%'
       order by 1`,
      [LIVE_SYNC_ROLE],
    );
    expect(rows.map((row) => row.schema)).toEqual(["public", "realtime"]);
  });

  it("runs every function in UTC, whatever time zone its session is in", async () => {
    const { rows } = await db.query<{ fn: string }>(
      `select p.oid::regprocedure::text as fn from pg_proc p
       where p.pronamespace = $1::regnamespace
         and not coalesce(p.proconfig, '{}') @> array['TimeZone=UTC'] order by 1`,
      [DB_SCHEMA],
    );
    expect(rows).toEqual([]);
  });

  it("returns no time for a session to render: none as a time, a row or a set", async () => {
    // What a function returns is turned to text by the session that called it, in its time zone.
    const { rows } = await db.query<{ fn: string }>(
      `select p.oid::regprocedure::text as fn from pg_proc p join pg_type t on t.oid = p.prorettype
       where p.pronamespace = $1::regnamespace
         and (p.proretset or t.typtype in ('c', 'p') and t.typname not in ('void', 'trigger')
           or t.typname in ('timestamptz', 'timestamp', 'timetz', 'time', 'date',
             '_timestamptz', '_timestamp', '_timetz', '_time', '_date'))
       order by 1`,
      [DB_SCHEMA],
    );
    expect(rows).toEqual([]);
  });

  it("gives a session in another time zone a clip's times in UTC", async () => {
    await db.exec("set local timezone to 'Asia/Ho_Chi_Minh'");
    const { rows } = await db.query<{ session: string; created_at: string; expires_at: string }>(
      `select to_jsonb(now()) #>> '{}' as session, made ->> 'created_at' as created_at,
         made ->> 'expires_at' as expires_at
       from copypaste.create_clip('zoned', '', null, null, null, false, null, null, null, false,
         'hash', '2100-01-01T05:00:00Z', null) as made`,
    );
    expect(rows).toEqual([
      {
        session: expect.stringMatching(/\+07:00$/) as string,
        created_at: expect.stringMatching(/\+00:00$/) as string,
        expires_at: "2100-01-01T05:00:00+00:00",
      },
    ]);
  });

  it("schedules the cleanup by the function's name in it", async () => {
    const { rows } = await db.query("select name, command from cron.job");
    expect(rows).toEqual([
      {
        name: "copypaste-reclaim-expired",
        command: `select ${DB_SCHEMA}.reclaim_expired()`,
      },
    ]);
  });
});
