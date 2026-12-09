# @copypaste/db

The database: its schema as SQL migrations, and the typed functions the server reaches it
through. Every read and write is a SQL function in the `copypaste` schema, called through a
`DbDriver`: on a PostgREST API (a Supabase project's by default), or on Postgres directly.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { connectPostgres } from "@copypaste/db/postgres";
import { findAndRenewClip } from "@copypaste/db/queries";

const { driver, end } = connectPostgres({ url: "postgres://app@localhost/copypaste" });
// Null when the name is free. A key proof's hash in `proofHashes` renews an encrypted clip.
const found = await findAndRenewClip(driver, "my-clip", { proofHashes: [] });
await end();
```

## Exports

| Import                     | Contents                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `@copypaste/db/driver`     | The `DbDriver` interface, `DbError` and `DB_SCHEMA`                                   |
| `@copypaste/db/queries`    | Typed functions for each SQL function                                                 |
| `@copypaste/db/rows`       | The row types the SQL functions return, and `uploadedFiles`, which reads them         |
| `@copypaste/db/postgres`   | `connectPostgres`: a driver on any Postgres                                           |
| `@copypaste/db/postgrest`  | `postgrestDb`: a driver on a PostgREST API, Supabase's or any                         |
| `@copypaste/db/settings`   | Rules for the database settings (`PostgresUrl`, `PostgrestUrl`)                       |
| `@copypaste/db/migrations` | Applies the migrations with dbmate, to Supabase or plain Postgres (`pnpm db:migrate`) |
| `@copypaste/db/test-db`    | For tests: every migration applied to PGlite, and its helpers                         |

## Folders

| Folder         | Holds                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrations/`  | One numbered SQL file per change, in dbmate's format. Never edit one a published release holds.                                                       |
| `tests/`       | SQL tests on PGlite, run by `pnpm test`: each named by the number of the migration it tests, and `copypaste-schema.test.ts` for the schema as a whole |
| `integration/` | Tests against the local Supabase stack, run by `pnpm test:db`                                                                                         |

`schema.sql` is the schema as the migrations leave it, dumped by `pnpm db:types`: read a
function's or a table's current definition there, rather than across the migrations.

## Commands

| Command           | What it does                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm db:migrate` | Applies pending migrations to the database at `DATABASE_URL`: a Supabase project's, as `postgres`, or a plain Postgres's, as a superuser |
| `pnpm test:db`    | Locks, grants, RLS and Realtime policies on the local Supabase stack                                                                     |
| `pnpm db:types`   | Regenerates `src/database.types.ts` and `schema.sql` from the local Supabase stack                                                       |

## See also

- [Database](../../docs/database.md)
- [Rules for changing the schema](../../docs/database.md#working-on-the-schema)
