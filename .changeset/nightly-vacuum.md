---
"@lynstack/copypaste": minor
---

On Supabase, the database gives the room of expired and replaced clips back to the disk every
night, so a site that stopped making clips at `DATABASE_SIZE_LIMIT_MB` makes them again once its
clips expire. Requests wait while it runs, for seconds, at 20:32 UTC:
[Operations](https://github.com/lynstack/copypaste/blob/main/docs/operations.md#nightly-vacuum)
says how to move it, and what to run on a Postgres without `pg_cron`.

Run `pnpm db:migrate` to schedule it.
