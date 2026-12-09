# API — Agent Instructions

Scoped to `packages/server`. The root `AGENTS.md` applies too. Read
[API routes](../../docs/architecture/api.md) before you add or change a route: which function parses,
authorizes, retries, announces, refuses and logs.

- Ask the owner before a change to the authorization rules.
- Never write a check, a retry loop or a log line of a route's own where that page names a function.
