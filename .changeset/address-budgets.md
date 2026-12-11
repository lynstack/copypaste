---
"@lynstack/copypaste": minor
"@lynstack/copypaste-cli": minor
"@lynstack/create-copypaste": minor
---

**Breaking**: `DATABASE_SIZE_LIMIT_MB` and `FILE_STORAGE_LIMIT_MB` have no default now: unset, the
site holds its database and its files to no size. They were 500 and 8000, so a site that relied on
either, on Supabase Free or R2's free 10 GB, sets it. `DATABASE_SIZE_LIMIT_MB` now also stops new
clips: once the database holds 90% of it, no more are made. Before, it only set when the
cleanup warned.

A site can also hold each client address to what it may store in a day, so one visitor can't
fill the file store or the database with a few large uploads or clips, or by saving one clip over
and over, and the daily cleanup warns as the site's files near their storage limit.

It can also hold each address to what it is sent of clips' text in a day, and, with
`SITE_DAILY_READS_MB`, all of them together, so a few visitors can't spend the month of egress your
database's plan includes: past the site's cap no one opens a clip until the next day.

Update your host:

- Run `pnpm db:migrate` before you deploy. If the new server started first, restart it after.
- Set `DATABASE_SIZE_LIMIT_MB` and `FILE_STORAGE_LIMIT_MB`, as above.
- To hold each address to a daily budget: add these lines to the `limits` of
  `copypaste.config.ts`; pass `addressBudgets` on in `server/configured-config.ts`, beside
  `fileStorageLimitBytes`; set `CLIENT_ADDRESS_HEADER` to the header your reverse proxy writes
  each client's address in (`x-forwarded-for` on Vercel and behind Caddy); and set the amounts
  you want. Each amount holds no one until set, and one set without the header fails every
  request that stores or reads a clip, naming the header. With the lines left out, the site holds
  no address to anything, as before.

  ```ts
  clientAddressHeader: env("CLIENT_ADDRESS_HEADER"),
  addressDailyFilesMb: env("ADDRESS_DAILY_FILES_MB"),
  addressDailyClipsMb: env("ADDRESS_DAILY_CLIPS_MB"),
  addressDailyRewritesMb: env("ADDRESS_DAILY_REWRITES_MB"),
  addressDailyReadsMb: env("ADDRESS_DAILY_READS_MB"),
  siteDailyReadsMb: env("SITE_DAILY_READS_MB"),
  ```

  [Limits and abuse](https://github.com/lynstack/copypaste/blob/main/docs/limits.md#what-one-address-may-store-in-a-day)
  says which header to name and what each amount counts.
