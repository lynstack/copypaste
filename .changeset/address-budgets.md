---
"@lynstack/copypaste": minor
"@lynstack/copypaste-cli": minor
"@lynstack/create-copypaste": minor
---

**Breaking**: `DATABASE_SIZE_LIMIT_MB` now also stops new clips. It only set when the cleanup
warned; now the site makes no new clip once its database holds 90% of it. The default is 500
(Supabase Free's), so a site with more room that leaves it unset takes no new clip once its
database is 450 MB on disk: set it to the size your database may reach.

A site can also hold each client address to what it may store in a day, so one visitor can't
fill the file store or the database with a few large uploads or clips, or by saving one clip over
and over, and the daily cleanup
warns as the site's files near their storage limit.

It can also hold each address to what it is sent of clips' text in a day, and, with
`SITE_DAILY_READS_MB`, all of them together, so a few visitors can't spend the month of egress your
database's plan includes: past the site's cap no one opens a clip until the next day.

Update your host:

- Run `pnpm db:migrate` before you deploy. If the new server started first, restart it after.
- Set `DATABASE_SIZE_LIMIT_MB`, as above.
- To hold each address to a daily budget, do all three: add these lines to the `limits` of
  `copypaste.config.ts`; pass `addressBudgets` on in `server/configured-config.ts`, beside
  `fileStorageLimitBytes`; and set `CLIENT_ADDRESS_HEADER` to the header your reverse proxy
  writes each client's address in (`x-forwarded-for` on Vercel and behind Caddy). With any of
  the three left out the site still runs, and holds no address to a budget, as before; with one
  amount's line alone left out, that amount takes its default.

  ```ts
  clientAddressHeader: env("CLIENT_ADDRESS_HEADER"),
  addressDailyFilesMb: env("ADDRESS_DAILY_FILES_MB"),
  addressDailyClipsMb: env("ADDRESS_DAILY_CLIPS_MB"),
  addressDailyRewritesMb: env("ADDRESS_DAILY_REWRITES_MB"),
  addressDailyReadsMb: env("ADDRESS_DAILY_READS_MB"),
  siteDailyReadsMb: env("SITE_DAILY_READS_MB"),
  ```

  [Configuration](https://github.com/lynstack/copypaste/blob/main/docs/configuration.md#what-one-address-may-store-in-a-day)
  says which header to name and what each amount counts.
