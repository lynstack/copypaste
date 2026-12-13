# Schema and Migrations — Agent Instructions

Scoped to `packages/db`. The root `AGENTS.md` applies too. Read
[Working on the schema](../../docs/database.md#working-on-the-schema) before you change a migration,
a SQL function or their tests: it holds every rule, with the test that keeps each.

- Ask the owner before any change to the schema, and before running a migration against a real
  deployment.
- Read a function's current definition in `schema.sql`, never in the migration that first made it.
- A schema change is a new migration. Only a migration `RELEASED_MIGRATIONS` doesn't list may be
  edited ([Working on the schema](../../docs/database.md#working-on-the-schema)); after editing
  one, start the stack afresh (`pnpm stack:down supabase --volumes`), run `pnpm db:types`, commit
  what it writes, and stop the stack.
- Prove each test by mutation, as the
  [copypaste-testing](../../.claude/skills/copypaste-testing/SKILL.md) skill says.
