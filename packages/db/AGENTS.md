# Schema and Migrations — Agent Instructions

Scoped to `packages/db`. The root `AGENTS.md` applies too.

- **The schema changes only by a new migration**, one numbered SQL file per change in
  `migrations/`, in dbmate's format: `-- migrate:up` first, and the down block every migration
  ends with, which refuses (they only go forward; `migration-files.test.ts` checks both). A
  migration a published release of `@lynstack/copypaste` holds is never edited, not even a
  comment: every deployment may have applied it. `RELEASED_MIGRATIONS`
  (`src/migration-files.ts`) lists each with the hash of its text, and `migration-files.test.ts`
  fails when a listed file changes; releasing the package adds an entry for every migration not
  listed yet, which publishing it demands (`check:release`, docs/development.md). One it doesn't
  list is applied by no deployment, so it may be edited in place.
  Every deployment, on Supabase or plain Postgres, gets a migration through `pnpm db:migrate`
  (dbmate, `src/migrate.ts`); running it against a real deployment is asked for first.
- **Every read and write the server makes is a SQL function** (`create_clip`,
  `find_and_renew_clip`, …), never a query of a table, which only the `postgrest` driver could
  send: a write carried out once per `Idempotency-Key` takes `p_idempotency_key` and calls
  `record_clip_request` in its own transaction, and the version and `updated_at` move on the
  database's clock. Its tests cover the record a write keeps, and one it doesn't keep when
  refused.
- **Each new migration gets tests**: every function, constraint and privilege it adds or changes,
  and each refusal it can raise. What it computes goes in `tests/` (PGlite, `test-db.ts`, run by
  `pnpm test`); a lock one write takes against another, a grant, an RLS or Realtime policy and
  pg_cron go in `integration/` (the local Supabase, `live-db.ts`, `pnpm test:db`), as PGlite has one
  session and only stand-ins of Supabase. A function's tests sit under a `describe` named for it, in
  the file named for the migration that makes it (`tests/0005-clip-writes.test.ts`);
  `copypaste-schema.test.ts` holds what spans every migration (privileges, names). Prove each by
  mutation, as the [copypaste-testing](../../.claude/skills/copypaste-testing/SKILL.md) skill says:
  a lock by removing it from the function in the local database and restoring it after.
- **A migration that names a part of Supabase** (a role, a schema, a function in `auth`,
  `realtime`, `storage` or `cron`) makes its stand-in first, as `0000` makes them: each only where
  missing, after a check (a Supabase project's `postgres` may not even re-create what exists), so
  the PGlite tests and `pnpm db:migrate` on plain Postgres apply it and Supabase is left as it is.
- **Regenerate the database types and `schema.sql`** after a schema change
  (`pnpm stack:up supabase`, then `pnpm db:types`, then `pnpm stack:down supabase`). A stack
  keeps its database, so after an edited migration start it afresh
  (`pnpm stack:down supabase --volumes`) before `db:types`.
  CI regenerates them from the migrations and fails when they differ from the committed files.
  `schema.sql` is where to read a function's current definition: a comment or doc names the
  function, never the migration file that holds it, which goes stale once another replaces it.
  The server reaches the database only through the typed functions in `src/`.
- **Limits have one source**, `@copypaste/core` (`packages/core/src/limits/`). The protocol's
  are enforced the same in the constraints and functions; the ones a site's operator sets are
  enforced by the API, the schema holding only their ceilings (`SITE_LIMIT_BOUNDS`) and a
  function taking the real limit as a parameter (`p_max_files`, `p_kept_days`). The schema tests
  import them, so a change fails until both agree.
- **A refusal is named by its code** (raised as the error's hint, matched against `REFUSALS`).
- **A function's name says what it writes and how it is checked.** A `find_`/`get_` function
  writes nothing unless its name says so (`find_and_renew_clip`). One that changes a clip only as
  the API authorized it (`p_burn_after_read`, checked after `lock_live_clip`) ends in
  `_as_authorized` (`copypaste-schema.test.ts`), and returns one status for one condition, as
  every such function does: `gone` (no clip, or expired; for a file's write, no such file too),
  `changed` (what the request was authorized against moved: `burn_after_read`, and for the
  writes that take `p_key_id` the clip's key, as a key's proof was checked against it),
  `encryption` (what the request sends is not under the clip's key: a text, a file, a slot), and
  each condition of its own under a status of its own (`behind` and `full` for an append,
  `expired` for a confirmation). A key moved under a delete or a file's removal is `changed`, not
  `encryption`: who may make it is what moved, so the API authorizes it again
  (`changeFreshClip`), which refuses a proof of the replaced key.
- **One function per name** (`copypaste-schema.test.ts`): a migration that changes a function's
  signature drops the old one in the same migration, then revokes and grants the new one, as a
  `create or replace` with other arguments makes a second function, still callable.
- **The app's objects live in the `copypaste` schema** (`DB_SCHEMA`), none in `public`, which a
  host's own tables may share: a migration names each object by that schema. Only `service_role`
  has usage of it (`supabase-roles.integration.ts`, `copypaste-schema.test.ts`).
- **RLS is on with no policies** for every table in `copypaste`, and `anon` and `authenticated`
  hold no privilege on any table or function there (tests check each; a new function is revoked from
  them in its migration, as Postgres lets every role execute it by default). The policies on
  `realtime.messages` admit a device only on the channels its token names, and only as the
  token's own role, `copypaste_live_sync` (`LIVE_SYNC_ROLE`), which holds nothing else
  (docs/architecture/live-sync.md).
