---
"@lynstack/copypaste": minor
---

The site's two limits that summed a row per address or per file on every request now keep their
total as they go: what the site sent today (`SITE_DAILY_READS_MB`), checked on every load, and what
its files take (`FILE_STORAGE_LIMIT_MB`), checked on every upload under a lock all uploads share.
Both cost the same however many addresses or files the site has.

- On the day you deploy this, loads sent before it don't count toward `SITE_DAILY_READS_MB`.
- The nightly vacuum is scheduled again with the two new tables, at 20:32 UTC: if you moved it to
  another hour, move it again (docs/operations.md, "Nightly vacuum").

Update your host: run `pnpm db:migrate` before you deploy.
