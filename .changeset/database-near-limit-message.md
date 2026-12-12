---
"@lynstack/copypaste": patch
---

The `database_near_limit` warning says what the site does next: at 90% of `DATABASE_SIZE_LIMIT_MB`
no new clip is made. The docs say what Supabase Free does past its 500 MB: it counts the daily
average over the billing cycle and may answer 402 to every project of the organization, while
read-only comes only at 95% of its 2 GB disk.
