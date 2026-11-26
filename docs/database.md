# Database

All of CopyPaste's tables and SQL functions live in one Postgres schema, `copypaste`, so they
never collide with a host app's tables in `public`.

## Drivers

The server reaches the database through one interface, `DbDriver` (`@copypaste/db`). It only
calls the schema's SQL functions by name, so both drivers do exactly the same work. Pick one with
`DB_DRIVER`. Either needs Postgres 16 or later (new Supabase projects run 17); the schema's
first migration (`0001_schema.sql`) refuses an older one.

| `DB_DRIVER`           | Connects to                                      | Settings                                                                                 |
| --------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `postgrest` (default) | A PostgREST API, a Supabase project's by default | `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`; or `POSTGREST_URL`, `POSTGREST_TOKEN` |
| `postgres`            | Any Postgres with the migrations, directly       | `DATABASE_URL`                                                                           |

Both run every call as the `service_role` role, which bypasses row-level security.

**`postgrest`** speaks PostgREST's API over HTTP (`@supabase/postgrest-js`). A Supabase project
serves one at `/rest/v1`, behind a gateway that asks for an `apikey` header: with `POSTGREST_URL`
unset, the driver calls the project's with its secret key as that header alone, which the gateway
turns into the `service_role` role's JWT. To call a PostgREST of your own in front of a Postgres
with the migrations, set `POSTGREST_URL` to its REST root and `POSTGREST_TOKEN` to a JWT whose
`role` is `service_role`, signed with its JWT secret; `POSTGREST_API_KEY` only if a gateway asks for
one.
PostgREST's own login must be able to take that role on (`grant service_role to authenticator`,
naming the role in its `db-uri`), as on Supabase.
The API must expose the `copypaste` schema (Supabase: **Settings → API → Exposed schemas**;
PostgREST: `db-schemas`).

**`postgres`** connects directly. `DATABASE_URL` needs no superuser, only a user granted
`service_role`:

```sql
create role app login password '…' in role service_role;
```

It works against a Supabase project too, through the project's own connection string.

### Poolers

Each server process holds a pool of up to `DATABASE_POOL_MAX` connections (10 by default). On
a host that runs many processes (serverless functions, several containers), put a pooler in
front of Postgres, such as PgBouncer or Supabase's Supavisor, and keep processes × pool under
its limit.

- **A session pooler**, or a direct connection, needs nothing more: the driver sets the role
  when it connects (`DATABASE_POOLER=session`, the default).
- **A transaction pooler** keeps neither a role set at connect nor a prepared statement past a
  transaction. Set `DATABASE_POOLER=transaction`, which sends neither, and have the user take on
  the role whenever it logs in:

  ```sql
  alter role app set role service_role;
  ```

Either way, a call that runs as any other role is refused before it reads or writes anything,
rather than read an empty database through row-level security, or write past it as a superuser.

With the `postgres` driver, live sync still goes through Supabase Realtime unless
`NEXT_PUBLIC_REALTIME_DRIVER=copypaste` ([Live sync](architecture/live-sync.md)).

## Migrations

Migrations are `packages/db/migrations/*.sql`, in [dbmate](https://github.com/amacneil/dbmate)'s
format, applied in order by `pnpm db:migrate` to the database `DATABASE_URL` names, whichever it
is:

| Target             | `DATABASE_URL`                                                                     |
| ------------------ | ---------------------------------------------------------------------------------- |
| A Supabase project | Its direct connection or session pooler, as `postgres`, with `?sslmode=require`    |
| A plain Postgres   | A superuser's, the same each run: the first migration makes the roles it grants to |

`db:migrate` (`@lynstack/copypaste/db/migrations`) runs dbmate: each migration in a transaction
of its own, recorded in `copypaste_migrations.schema_migrations`; one run at a time (a lock held
for the run), and none applied before one already applied. A failed migration is rolled back and
stops the run. It refuses, applying nothing, a database that holds a migration the release lacks
(a newer release migrated it), and one the URL misnames, which it never creates. The first
migration, `0000_supabase_stand_ins.sql`, makes stand-ins for what Supabase provides (the roles
the schema grants to, and the `storage`, `realtime` and `cron` schemas it references), each only
where it is missing, so on a Supabase project it changes nothing. Migrations only go forward:
each one's down block refuses, so `dbmate rollback` fails rather than forget a migration whose
changes stay. A transaction-mode pooler can't hold the lock: point `DATABASE_URL` at a direct
connection or a session pooler for it. It waits up to a minute for the database to take
connections, so one it can't reach (a wrong host or password) is reported after that minute.

dbmate is a program for each platform, which npm installs with the package: Linux (x64, arm64,
arm, ia32, Alpine's musl included), macOS (x64, arm64) and Windows (x64). On another,
`db:migrate` stops, naming the platform; run it from one of these.

On plain Postgres there is no `pg_cron`, so expired clips are removed by the app's cleanup
endpoint instead, called every five minutes by the scheduler ([Operations](operations.md#cleanup)).

## Security

- Row-level security is on, with no policies. The `anon` and `authenticated` roles hold no
  privilege on any table, and the SQL functions are revoked from them. Only the server, as
  `service_role`, reads or writes. A live-sync token's role, `copypaste_live_sync`, may only
  read and send on `realtime.messages`, as its policies allow.
- Every deleted confirmed file row queues its stored object for deletion (`storage_gc`),
  whatever deleted it. A pending row names no object yet: its upload's own tombstone, queued when
  it was registered, deletes that.

## Working on the schema

The rules for writing a migration and its tests are in
[`packages/db/AGENTS.md`](../packages/db/AGENTS.md). In short:

- Never edit a migration a published release holds (`RELEASED_MIGRATIONS` lists them, and a
  test fails when one changes): a deployment may have applied it. Add a new one.
- The SQL functions, constraints and privileges are tested on PGlite in `pnpm test`.
- What PGlite can't show (row locks across two transactions, Supabase's grants, RLS and
  Realtime) is tested by `pnpm test:db` against the local Supabase stack.
- After a new migration, regenerate the types and `packages/db/schema.sql`:
  `pnpm stack:up supabase`, then `pnpm db:types`. CI fails when they differ.
- `packages/db/schema.sql` is the schema as the migrations leave it: read a function's or a
  table's current definition there, not in the migration that first made it.
