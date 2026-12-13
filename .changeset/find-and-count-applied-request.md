---
"@lynstack/copypaste": minor
---

**Breaking** A new migration renames the database function that looks up a retried write's record
(`find_applied_request` to `find_and_count_applied_request`), as it counts a reveal sent again.

Update your host: run `pnpm db:migrate`, then deploy at once. Between the two, the server you run
fails every write sent with an `Idempotency-Key` (a delete, a reveal, a link, a file, …) and
`/api/health` answers 503.
