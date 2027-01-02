# @lynstack/copypaste-cli

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.1

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Patch Changes

- bdc117b: `append` no longer exits 7 with `mayHaveLanded` when its only retries were after the site got too
  many requests (429) or was busy with another change of the clip (503 `busy`), and the clip then
  changed: nothing of it committed, so it reads the clip again and adds its text.

## 0.2.0

### Minor Changes

- e6d7790: **Breaking**: `DATABASE_SIZE_LIMIT_MB` and `FILE_STORAGE_LIMIT_MB` have no default now: unset, the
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

- a9d161f: The realtime server can hold each client address to a number of connections and to what it sends
  in a day, and itself to what it sends in all, so a script can't run up its host's bandwidth bill.
  Past a limit, a page says live sync is paused and when it starts again, still saves, and offers
  Check for changes; `copypaste watch` says so and checks every few seconds.

  A server without these settings holds no one to them, as before. To set them, update the realtime
  server's image and give it `CLIENT_ADDRESS_HEADER`, `REALTIME_ADDRESS_MAX_CONNECTIONS`,
  `REALTIME_ADDRESS_DAILY_MB` and `REALTIME_DAILY_MB` (docs/limits.md, "What live sync may send
  in a day"). Update the app first: an older page shows live sync off, without the reason.

- a1011ca: `CLIP_MAX_TEXT_KB` now also caps the editing history a clip keeps beside its text, at four times
  the limit, from 256 KB to 2 MB. On a site that lowered it, one clip could still take 2 MB of
  history, stored and sent with each load. The default site keeps 2 MB, as before.

  A site that set it below 512: once you deploy, a page open since before, or an older `copypaste`,
  can't save a clip whose history is past the new cap, and that page doesn't say so. Copy what it
  holds, then reload it, and update `copypaste`.

## 0.1.0

### Minor Changes

- First release: read and write CopyPaste clips from a terminal, as `copypaste` or `cpst`. Text,
  files, end-to-end encryption, burn after read and a live watch, with `--json` output and an exit
  code per kind of failure for scripts and agents.
