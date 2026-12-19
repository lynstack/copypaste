# Database

This page is for an operator choosing and setting up the database, and for a developer changing
its schema. It describes the two database drivers, poolers, Neon, and how migrations are
applied.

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

Both run every call as the `service_role` role, which bypasses row-level security. Every
function runs in UTC, so the times the app reads are the same whatever time zone the database,
the role or the connection is in.

**`postgrest`** speaks PostgREST's API over HTTP (`@supabase/postgrest-js`). A Supabase project
serves one at `/rest/v1`, behind a gateway that asks for an `apikey` header: with `POSTGREST_URL`
unset, the driver calls the project's with its secret key as that header alone, which the gateway
turns into the `service_role` role's JWT. To call a PostgREST of your own in front of a Postgres
with the migrations, set `POSTGREST_URL` to its REST root and `POSTGREST_TOKEN` to a JWT whose
`role` is `service_role`, signed with its JWT secret; `POSTGREST_API_KEY` only if a gateway asks for
one.
PostgREST's own login must be able to take that role on (`grant service_role to authenticator`,
naming the role in its `db-uri`), as on Supabase.
The API must expose the `copypaste` schema (Supabase: **Project settings → Data API → Exposed schemas**;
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
  when it connects (`DATABASE_POOLER=session`, the default). A server that drops what a client
  sets at connect, as [Neon](#neon) does, is the exception.
- **A transaction pooler** keeps neither a role set at connect nor a prepared statement past a
  transaction. Set `DATABASE_POOLER=transaction`, which sends neither, and have the user take on
  the role whenever it logs in:

  ```sql
  alter role app set role service_role;
  ```

Either way, a call that runs as any other role is refused before it reads or writes anything,
rather than read an empty database through row-level security, or write past it as a superuser.

### Neon

[Neon](https://neon.com) runs with the `postgres` driver, on Postgres 16 or later. Two things
differ from a Postgres of your own:

- **Neon drops the role the driver sets at connect**, on its direct connection and its pooled
  one (the `-pooler` host) alike, so the app's user takes it on whenever it logs in. Make it as
  the project's owner role, before the app first connects (a pooled connection already open
  keeps what it logged in with):

  ```sql
  create role app login password '…' in role service_role;
  alter role app set role service_role;
  ```

- **The owner role stands in for a superuser**: it is none, but may make what the first
  migration makes, a role exempt from row-level security among them. Run `db:migrate` as it, on
  the direct connection string.

For the app, `DATABASE_URL` is that user's connection string: the pooled one with
`DATABASE_POOLER=transaction`, or the direct one. Neon has no API of the kind the `postgrest`
driver calls, no Realtime and no file storage: set `DB_DRIVER=postgres`, choose
[live sync](configuration.md#live-sync) and [file storage](file-storage.md) apart from it, and
have a scheduler call the [cleanup](operations.md#cleanup), which any plain Postgres needs. On a
project that scales to zero, the first request after a pause waits for the database to start.

## Migrations

Migrations are `packages/db/migrations/*.sql`, in [dbmate](https://github.com/amacneil/dbmate)'s
format, applied in order by `pnpm db:migrate` to the database `DATABASE_URL` names, whichever it
is:

| Target             | `DATABASE_URL`                                                                     |
| ------------------ | ---------------------------------------------------------------------------------- |
| A Supabase project | Its direct connection or session pooler, as `postgres`, with `?sslmode=require`    |
| A plain Postgres   | A superuser's, the same each run: the first migration makes the roles it grants to |
| A Neon project     | Its owner role's direct connection (not the `-pooler` host), the same each run     |

`db:migrate` (`@lynstack/copypaste/db/migrations`) runs dbmate:

- **Each migration runs in a transaction of its own**, and is recorded in
  `copypaste_migrations.schema_migrations`. A failed migration is rolled back and stops the run.
- **One run at a time.** A lock is held for the run.
- **A transaction-mode pooler can't hold the lock.** Point `DATABASE_URL` at a direct
  connection or a session pooler for it.
- **In order only.** No migration is applied before one already applied.
- **It refuses some databases, applying nothing**: one that holds a migration the release lacks
  (a newer release migrated it), and one the URL misnames, which it never creates.
- **Migrations only go forward.** Each one's down block refuses, so `dbmate rollback` fails
  rather than forget a migration whose changes stay.
- **It waits up to a minute for the database to take connections.** So a database it can't
  reach (a wrong host or password) is reported after that minute.

The first migration, `0000_supabase_stand_ins.sql`, makes stand-ins for what Supabase provides:
the roles the schema grants to, and the `storage`, `realtime` and `cron` schemas it references.
It makes each only where it is missing, so on a Supabase project it changes nothing.

dbmate is a program for each platform, which npm installs with the package: Linux (x64, arm64,
arm, ia32, Alpine's musl included), macOS (x64, arm64) and Windows (x64). On another,
`db:migrate` stops, naming the platform; run it from one of these.

The migrations schedule two `pg_cron` jobs: reclaiming expired clips every five minutes, and the
[nightly vacuum](operations.md#nightly-vacuum). Where the server runs `pg_cron` for the database
(its `cron.database_name` setting names it, as on Supabase), `0007_cleanup.sql` installs the
extension and the jobs run. Elsewhere `0000` makes a stand-in `cron` schema, which records each
job and runs none, and which keeps `pg_cron` from being installed in that database later. So set
up `pg_cron` before the first `db:migrate`, or its jobs never run there: the app's
[cleanup](operations.md#cleanup) removes expired clips instead, and the nightly vacuum is yours to
run.

## Security

- Row-level security is on, with no policies: only the server, as `service_role`, reads or
  writes ([Data access](architecture/security.md#data-access) has each role and what it may do).
- Every deleted confirmed file row queues its stored object for deletion (`storage_gc`),
  whatever deleted it. A pending row names no object yet: its upload's own tombstone, queued when
  it was registered, deletes that.

## Working on the schema

These are the rules for a migration and its tests, in `packages/db`. Paths below are from that
folder unless they start at the repository's root.

- **The schema changes only by a new migration**, one numbered SQL file per change in
  `packages/db/migrations/`, in dbmate's format: `-- migrate:up` first, and the down block every
  migration ends with, which refuses (they only go forward; `migration-files.test.ts` checks
  both). A migration a published release of `@lynstack/copypaste` holds is never edited, not even
  a comment: every deployment may have applied it. `RELEASED_MIGRATIONS`
  (`packages/db/src/migration-files.ts`, read from `packages/db/src/released-migrations.json`)
  lists each with the hash of its text, and `migration-files.test.ts` fails when a listed file
  changes; `pnpm release:version` adds an entry for every migration not listed yet, which
  publishing the package demands (`check:release`, [Releasing](releasing.md)). One it doesn't list
  is applied by no deployment, so it may be edited in place. Every deployment, on Supabase or
  plain Postgres, gets a migration through `pnpm db:migrate` (dbmate,
  `packages/db/src/migrate.ts`).
- **Every read and write the server makes is a SQL function** (`create_clip`,
  `find_and_renew_clip`, …), never a query of a table, which only the `postgrest` driver could
  send: a write carried out once per `Idempotency-Key` takes `p_idempotency_key` and calls
  `record_clip_request` in its own transaction, with its kind (an entry of
  `APPLIED_REQUEST_KINDS`, `src/clip-requests.ts`, which `clip_requests.kind` lists too; a test
  compares them), and the version and `updated_at` move on the database's clock. Its tests cover
  the record a write keeps, and one it doesn't keep when refused.
- **Each new migration gets tests**: every function, constraint and privilege it adds or changes,
  and each refusal it can raise. What it computes goes in `tests/` (PGlite, `test-db.ts`, run by
  `pnpm test`); a lock one write takes against another, a grant, an RLS or Realtime policy and
  pg_cron go in `integration/` (the local Supabase, `live-db.ts`, `pnpm test:db`), as PGlite has
  one session and only stand-ins of Supabase. A function's tests sit under a `describe` named for
  it, in the file named for the migration that makes it (`tests/0005-clip-writes.test.ts`);
  `copypaste-schema.test.ts` holds what spans every migration (privileges, names). Prove each by
  breaking what it guards and seeing it fail: a lock by removing it from the function in the local
  database and restoring it after.
- **A migration that names a part of Supabase** (a role, a schema, a function in `auth`,
  `realtime`, `storage` or `cron`) makes its stand-in first, as `0000` makes them: each only where
  missing, after a check (a Supabase project's `postgres` may not even re-create what exists), so
  the PGlite tests and `pnpm db:migrate` on plain Postgres apply it and Supabase is left as it is.
- **Regenerate the database types and `schema.sql`** after a schema change (`pnpm stack:up
supabase`, then `pnpm db:types`, then `pnpm stack:down supabase`). A stack keeps its database,
  so after an edited migration start it afresh (`pnpm stack:down supabase --volumes`) before
  `db:types`. CI regenerates them from the migrations and fails when they differ from the
  committed files. `schema.sql` is where to read a function's current definition: a comment or doc
  names the function, never the migration file that holds it, which goes stale once another
  replaces it. The server reaches the database only through the typed functions in
  `packages/db/src/`.
- **Limits have one source**, `@copypaste/core` (`packages/core/src/limits/`). The protocol's are
  enforced the same in the constraints and functions; the ones a site's operator sets are enforced
  by the API, the schema holding only their ceilings (`SITE_LIMIT_BOUNDS`) and a function taking
  the real limit as a parameter (`p_max_files`, `p_kept_days`). The schema tests import them, so a
  change fails until both agree.
- **A refusal is named by its code** (raised as the error's hint, matched against `REFUSALS`).
- **A function's name says what it writes and how it is checked.** A `find_`/`get_` function
  writes only what its name says, and the read budget it is passed: `find_and_renew_clip` renews
  the clip, `find_and_count_applied_request` counts a reveal's replay (`clip_requests.replays`),
  and each that takes `p_reads` spends the bytes of its answer from the address's reads of the day
  (`spend_read_budget`, which writes `address_budgets` and `site_reads`, and refuses once they are
  spent). One that
  changes a clip only as the API authorized it (`p_burn_after_read`, checked after
  `lock_live_clip`) ends in `_as_authorized` (`copypaste-schema.test.ts`), and returns one status
  for one condition. These are every status such a function returns:
  - `ok`: the write is done.
  - `gone`: no clip, or expired; for a file's write, no such file too.
  - `changed`: what the request was authorized against moved: `burn_after_read`, and for the
    writes that take `p_key_id` the clip's key, as a key's proof was checked against it.
  - `encryption`: what the request sends is not under the clip's key (a text, a file, a slot).
  - `replayed`: a copy of the request under the same `Idempotency-Key` committed while this one
    waited for the clip's lock (adding a link or a key slot, registering a file, sending an entry).
  - `full`: the clip holds all it may of what the write adds (links of the kind, key slots, its
    update log for an append, files, entries).
  - `storageFull`: registering the file would take the site's files past `p_max_stored_bytes`.
  - `taken` and `missing`, adding a link: its id is another link's; the link it replaces isn't the
    clip's.
  - `slotTaken`, adding a key slot: its id is another slot's.
  - `behind`, an append: the version it follows was folded into the text, or is past the clip's.
  - `entriesChanged`, an append or dropping entries: the entries it takes are not the ones held.
  - `stale`, `slotsChanged`, `linksChanged`, `filesChanged` and `entriesPending`, a rekey: the
    version, the key slots, the links or the files it was built against moved, or entries wait.
  - `expired`, confirming or copying a file: its upload's window passed.
  - `confirmed`, copying or removing a pending file: its upload is already confirmed.

  A key moved under a delete or a file's removal is `changed`, not `encryption`: who may make it
  is what moved, so the API authorizes it again (`changeFreshClip`), which refuses a proof of the
  replaced key.

- **Every function runs in UTC** (`set timezone = 'UTC'`, beside its `set search_path = ''`;
  `copypaste-schema.test.ts`): the API reads the times a function returns as text, which a
  database's, a role's or a connection's time zone would otherwise change, and no driver can ask
  every server for one (a pooler or a host may drop it). A function returns a time inside its
  `jsonb`, never as a time, a row or a set, which the calling session would turn to text.
- **A function the server calls returns one value**: never a set or nothing (`void`), and with
  no OUT arguments. `createPostgresDriver` (`src/postgres-driver.ts`) refuses each, and a name
  with overloads, as PostgREST would answer each otherwise or need a call of another shape.
- **One function per name** (`copypaste-schema.test.ts`): a migration that changes a function's
  signature drops the old one in the same migration, then revokes and grants the new one, as a
  `create or replace` with other arguments makes a second function, still callable.
- **The app's objects live in the `copypaste` schema** (`DB_SCHEMA`), none in `public`, which a
  host's own tables may share: a migration names each object by that schema. Only `service_role`
  has usage of it (`supabase-roles.integration.ts`, `copypaste-schema.test.ts`).
- **A migration that makes a table adds it to the nightly vacuum**: it schedules
  `copypaste-vacuum` again with the table named (`0010-nightly-vacuum.test.ts`), and its changeset
  says that this sets the job's hour back for a site that moved it.
- **RLS is on with no policies** for every table in `copypaste`, and `anon` and `authenticated`
  hold no privilege on any table or function there (tests check each; a new function is revoked
  from them in its migration, as Postgres lets every role execute it by default). The policies on
  `realtime.messages` admit a device only on the channels its token names, and only as the token's
  own role, `copypaste_live_sync` (`LIVE_SYNC_ROLE`), which holds nothing else ([Live
  sync](architecture/live-sync.md#channels)).
