# @lynstack/create-copypaste

## 0.9.0

### Minor Changes

- 4a7196f: A new site takes the teal theme of [Gốm](https://github.com/lynstack/gom) 0.6 in place of violet: its
  tab icons, and the app's own colors and logo.

  What a host that exists may change is in the changelog of `@lynstack/copypaste`.

## 0.8.0

No changes in this release.

## 0.7.0

### Minor Changes

- e40b394: A new site loads the typeface Be Vietnam Pro in place of Inter and Geist Mono, and no longer
  installs `@ark-ui/react`: the app is drawn with [Gốm](https://github.com/lynstack/gom), which comes
  with `@lynstack/copypaste`.

  What a host that exists may change is in the changelog of `@lynstack/copypaste`.

## 0.6.0

### Patch Changes

- 695355d: A new site installs Next.js 16.5.3, Ark UI 5.40.3, `postgres` 4.3.0, `@supabase/postgrest-js`
  2.120.1, OpenTelemetry 3.2.0 and pnpm 12.30.1, and live sync on Supabase is built on
  `@supabase/realtime-js` 2.120.1.

  A host that exists keeps the versions it has: to take these, change them in its `package.json`
  and install.

## 0.5.1

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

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

- 43e2a79: **Breaking**: `localeRewrites` and `GlobalErrorPage` now take the site's language, so a host that
  exists must pass it before it builds again.

  A site can speak Vietnamese first: `DEFAULT_LANGUAGE=vi` (read at build) is what a reader gets who
  hasn't picked a language and whose browser's the site doesn't speak, and puts the Vietnamese home
  page at `/`, the English one at `/?lang=en`. Unset, English as before.

  Update your host:

  - `copypaste.config.ts`: add `language: env("DEFAULT_LANGUAGE")` to `site`.
  - `next.config.ts`: pass it to the rewrites, `localeRewrites(mountedAt, config.defaultLocale())`.
  - `app/global-error.tsx`: pass `defaultLocale={config.defaultLocale()}` to `GlobalErrorPage`.
  - With Docker: `ARG DEFAULT_LANGUAGE` in the Dockerfile and `DEFAULT_LANGUAGE: ${DEFAULT_LANGUAGE:-}`
    in `compose.yml`'s build arguments.

- 090e145: **Breaking**: the proxy reads where files are from the settings alone. It no longer needs the file
  store's driver, nor `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, so a server that
  serves only the pages can run without them. It still needs the other `S3_*` settings and
  `STORAGE_DRIVER`, set as on the API's server
  ([File storage](https://github.com/lynstack/copypaste/blob/main/docs/file-storage.md)).

  Update your host, or its build fails:

  - In `server/configured-shell.ts`, replace `storage: drivers.storage` with
    `fileOrigins: config.fileOrigins`, and remove the import of `./drivers`.
  - In `server/configured-config.ts`, take `storage` from `serverDeps(config, drivers)` beside `db`,
    and add it to `api`.

  If your `configured-shell.ts` gave a store of your own, not one the settings choose, return the
  origins its `browserOrigins` named from `fileOrigins` instead: a store has no `browserOrigins` now.

  With one of those three settings missing on the API's server, the Content Security Policy still
  allows the store, so the proxy logs no `csp_config_error`. Uploads fail with a 500, logged as
  `api_error`, and `/api/health` responds 503.

- 9a7bbdc: A project that runs on Vercel alone comes with `CLIENT_ADDRESS_HEADER=x-forwarded-for` in its
  `.env.example`, so holding each address to a daily amount takes only setting the amount.

- a78c0cb: A site can have its own color: `BRAND_COLOR_LIGHT` and `BRAND_COLOR_DARK` (read at build, in hex or
  OKLCH) replace the primary color of each theme, its buttons, links and focus ring, with white or
  near-black text on it, whichever reads best, on every page the password page included. Text in the
  color must read 4.5:1 on its theme's background, card and secondary surfaces and on its own light
  tints over them, and an OKLCH color must be one sRGB holds, or the build fails saying where, by how
  much and which way to move. Unset, the app's own colors.

  To use them in a host that exists, add
  `brand: { light: env("BRAND_COLOR_LIGHT"), dark: env("BRAND_COLOR_DARK") }` to `site` in
  `copypaste.config.ts`, and, with Docker, an `ARG` for each in the Dockerfile and a build argument for each in `compose.yml`.

- 5093707: A site can link its privacy policy and terms of use from every page's footer: `PRIVACY_POLICY_URL`
  and `TERMS_URL` (read at build), each an `https://` address or a path on the site such as
  `/privacy`. They sit before Report abuse, and on a phone on a line of their own below. Unset, no
  link, and the footer is as before.

  To use them in a host that exists, add
  `legal: { privacy: env("PRIVACY_POLICY_URL"), terms: env("TERMS_URL") }` to `site` in
  `copypaste.config.ts`, and, with Docker, an `ARG` for each in the Dockerfile and a build argument
  for each in `compose.yml`.

- a9d161f: The realtime server can hold each client address to a number of connections and to what it sends
  in a day, and itself to what it sends in all, so a script can't run up its host's bandwidth bill.
  Past a limit, a page says live sync is paused and when it starts again, still saves, and offers
  Check for changes; `copypaste watch` says so and checks every few seconds.

  A server without these settings holds no one to them, as before. To set them, update the realtime
  server's image and give it `CLIENT_ADDRESS_HEADER`, `REALTIME_ADDRESS_MAX_CONNECTIONS`,
  `REALTIME_ADDRESS_DAILY_MB` and `REALTIME_DAILY_MB` (docs/limits.md, "What live sync may send
  in a day"). Update the app first: an older page shows live sync off, without the reason.

- 5b0cd52: A site can name itself: `SITE_NAME` (read at build, at most 40 characters) replaces CopyPaste in the
  header and footer, every tab's title, link previews and the installed app. Unset, the site is still
  called CopyPaste.

  To use it in a host that exists, add `name: env("SITE_NAME")` to `site` in `copypaste.config.ts`,
  and, if you build with Docker, `ARG SITE_NAME` before `ARG SITE_URL` in the Dockerfile
  and `SITE_NAME: ${SITE_NAME:-}` in `compose.yml`'s build arguments.

## 0.1.0

### Minor Changes

- First release: `npm create @lynstack/copypaste@latest` writes a Next.js site that runs
  CopyPaste, on Vercel or a Node server, with the database, file storage and live sync you choose.
