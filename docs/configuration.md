# Configuration

This page is for whoever sets up or runs a CopyPaste site. It lists every environment variable the
app reads, what each holds, and when it is required.

In your project, copy `.env.example` to `.env` (`.env.local` for `next dev`) and fill it in. That
file comments every variable your project's choices read, and the project's `copypaste.config.ts`
maps each setting to its variable. In this repository, the reference host's files are in
`apps/host-next` ([Development](development.md)).

The server reads a variable the first time it needs it, so a missing one breaks only the feature
that uses it. Variables marked **build** are fixed into the build: change one and build again.

| Section                       | Sets                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------- |
| [Supabase](#supabase)         | The Supabase project, for a site that runs on one                            |
| [Database](#database)         | Which database driver, and a database outside Supabase                       |
| [Live sync](#live-sync)       | What carries live sync, its keys, our realtime server                        |
| [File storage](#file-storage) | The file store's driver                                                      |
| [Cleanup](#cleanup)           | The secret the cleanup's scheduler sends                                     |
| [Site](#site)                 | The name, language, address, base path, abuse contact, legal pages, password |
| [Limits](#limits)             | What clips may hold and how long they last                                   |
| [Logs](#logs)                 | The log's level, format and service name                                     |
| [Traces](#traces)             | OpenTelemetry's exporter and sampler                                         |

## Supabase

A Supabase project's settings. The default database driver, `postgrest`, reaches the project's
API, and `NEXT_PUBLIC_REALTIME_DRIVER=supabase` carries live sync on its Realtime.

| Variable                               | Required when                                 | What it is                                                                                                                                                                                                                    |
| -------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | The database or live sync runs on the project | **build.** The Supabase project's URL.                                                                                                                                                                                        |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `NEXT_PUBLIC_REALTIME_DRIVER=supabase`        | **build.** The project's publishable key, `sb_publishable_…`. The browser uses it only to join live-sync channels.                                                                                                            |
| `SUPABASE_SECRET_KEY`                  | The database or live sync runs on the project | Server only. A secret key, `sb_secret_…`. Every read and write of a clip goes through it, unless `POSTGREST_URL` or `DB_DRIVER=postgres` names another API. Live sync's announcements to Supabase Realtime go through it too. |

A site needs none of the Supabase variables when both its database and its live sync run
elsewhere: `DB_DRIVER=postgres` or `POSTGREST_URL` ([Database](#database)), with
`NEXT_PUBLIC_REALTIME_DRIVER=copypaste` or no live sync ([Live sync](#live-sync)).

## Database

Which API the server reaches Postgres through. A site on a Supabase project sets none of these.
[Database](database.md) describes each driver.

| Variable            | Required when                  | What it is                                                                                                                                             |
| ------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DB_DRIVER`         | The driver is `postgres`       | `postgrest` (default) or `postgres`, among the drivers the host lists.                                                                                 |
| `POSTGREST_URL`     | Optional, with `postgrest`     | A PostgREST API's REST root in place of the Supabase project's `/rest/v1`.                                                                             |
| `POSTGREST_TOKEN`   | `POSTGREST_URL` is set         | A JWT whose role is `service_role`, sent as the Bearer token.                                                                                          |
| `POSTGREST_API_KEY` | Optional, with `POSTGREST_URL` | The `apikey` header a gateway in front of the API asks for.                                                                                            |
| `DATABASE_URL`      | `DB_DRIVER=postgres`           | The connection string, for a user that may `set role service_role`. `db:migrate` reads it too, as another user ([Migrations](database.md#migrations)). |
| `DATABASE_POOL_MAX` | Optional, with `postgres`      | The most connections each server process holds, 1–1000. Default 10.                                                                                    |
| `DATABASE_POOLER`   | Optional, with `postgres`      | `session` (default) or `transaction`, behind a transaction pooler. See [Poolers](database.md#poolers).                                                 |

## Live sync

`NEXT_PUBLIC_REALTIME_DRIVER` turns live sync on by naming what carries it. Unset (or `none`), the
site runs without live sync: pages still save and load, and catch up when looked at
([Without live sync](architecture/live-sync.md#without-live-sync)). With either driver, the
signing key and the topic secret are both required. [Live sync](architecture/live-sync.md) says
how it works.

| Variable                      | Required when              | What it is                                                                                                                                                                            |
| ----------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_REALTIME_DRIVER` | The site has live sync     | **build.** `supabase` (the project's Realtime) or `copypaste` (our own realtime server), among those the host lists.                                                                  |
| `REALTIME_SIGNING_KEY`        | The site has live sync     | An ES256 private key (a JWK with `kid`) that signs short-lived channel tokens.                                                                                                        |
| `REALTIME_TOPIC_SECRET`       | The site has live sync     | At least 32 random characters. Channel names are hashed with it, so they don't reveal clips.                                                                                          |
| `NEXT_PUBLIC_REALTIME_URL`    | The driver is `copypaste`  | **build.** The realtime server as browsers reach it, e.g. `wss://realtime.example.com`.                                                                                               |
| `REALTIME_SERVER_SECRET`      | The driver is `copypaste`  | 32+ random characters the app uses to post announcements. Same value on both servers.                                                                                                 |
| `REALTIME_INTERNAL_URL`       | Optional, with `copypaste` | The realtime server as the app's server reaches it, e.g. `http://realtime:27101`.                                                                                                     |
| `NEXT_PUBLIC_STUN_URLS`       | Optional                   | **build.** Up to 4 STUN servers, split by commas, that a direct transfer asks, e.g. `stun:stun.cloudflare.com:3478`. Unset, a file goes directly only between devices on one network. |

Generate the key with `npx supabase gen signing-key --algorithm ES256` and each secret with
`openssl rand -base64 32`.

### Our realtime server

Our realtime server is a program of its own and reads its own settings. In your project they are
in `realtime/.env`, and its `.env.example` says what each holds. In this repository they are in
`apps/realtime-node/.env`.

| Required | Variable                                                                                                      | What it is                                                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Yes      | `REALTIME_PUBLIC_KEY`                                                                                         | The public half of the app's `REALTIME_SIGNING_KEY`: the same JSON without `"d"`. A private key is refused, so the server never holds what signs tokens. |
| Yes      | `REALTIME_SERVER_SECRET`                                                                                      | The same value as the app's.                                                                                                                             |
| No       | `LOG_LEVEL`, `LOG_FORMAT`, `OTEL_SERVICE_NAME`                                                                | The log settings, as the app's ([Logs](#logs)).                                                                                                          |
| No       | `REALTIME_MAX_CONNECTIONS` (default 2000)                                                                     | The connections it holds at once, each about 10 KB of memory while idle. One more is refused as it connects.                                             |
| No       | `REALTIME_MAX_CHANNEL_MEMBERS` (default 200)                                                                  | The connections it lets on one channel. Keep it well over `LIVE_SYNC_MAX_DEVICES`: those following a clip by a read-only link count too.                 |
| No       | `CLIENT_ADDRESS_HEADER`, `REALTIME_ADDRESS_MAX_CONNECTIONS`, `REALTIME_ADDRESS_DAILY_MB`, `REALTIME_DAILY_MB` | [What live sync may send in a day](limits.md#what-live-sync-may-send-in-a-day).                                                                          |
| No       | `PORT` (default 27101)                                                                                        | In this repository only: the port it listens on.                                                                                                         |

[What our server holds](architecture/live-sync.md#what-our-server-holds) says what these limits
bound, and what the server bounds without a setting.

When you rotate the signing key, update `REALTIME_PUBLIC_KEY` too. Until then, the server refuses
every token and pages save without live sync.

## File storage

| Variable         | Required when        | What it is                                                                                                                                          |
| ---------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STORAGE_DRIVER` | The site takes files | The file store's API: `s3`, with the `S3_*` settings it requires. Unset or `none`, the site [takes no files](file-storage.md#a-site-without-files). |

See [File storage](file-storage.md) for each store's settings.

## Cleanup

| Variable      | Required when         | What it is                                                                                                |
| ------------- | --------------------- | --------------------------------------------------------------------------------------------------------- |
| `CRON_SECRET` | The cleanup is to run | At least 32 random characters the cleanup's scheduler sends as a Bearer token. Unset, the cleanup is off. |

[Operations](operations.md#cleanup) says what the cleanup does and how each deployment schedules
it.

## Site

Each is optional.

| Variable              | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_NAME`           | **build.** The site's name, e.g. `Acme Paste`, at most 40 characters: in the header and footer, the tab's title, link previews and the installed app. Unset, `CopyPaste`.                                                                                                                                                                                                                                                                    |
| `DEFAULT_LANGUAGE`    | **build.** The site's language, `en` or `vi`: a reader gets it who hasn't picked one and whose browser's the site doesn't speak, and its home page is at the root, the other's at `/?lang=…`. Unset, `en`.                                                                                                                                                                                                                                   |
| `BRAND_COLOR_LIGHT`   | **build.** The site's color in the light theme, in hex or OKLCH, e.g. `#006b55`: its buttons, links and focus ring, with text on it in white or near black, whichever reads best. Text in it must read 4.5:1 on the theme's background, card, popover and secondary surfaces, and on its own light tints over the first three, and an OKLCH color must be one sRGB holds, or the build fails saying where and by how much. Unset, the app's. |
| `BRAND_COLOR_DARK`    | **build.** The same in the dark theme, lighter to read on its dark surfaces, e.g. `#5fceb3`. Unset, the app's.                                                                                                                                                                                                                                                                                                                               |
| `SITE_URL`            | **build.** The site's address, e.g. `https://paste.example.com`, which link previews, `sitemap.xml` and `robots.txt` name. On Vercel, leave it empty.                                                                                                                                                                                                                                                                                        |
| `COPYPASTE_BASE_PATH` | **build.** Mounts the app below a path, e.g. `/paste`, its scripts and styles too: a proxy in front forwards that one path. See [Embedding](embedding.md).                                                                                                                                                                                                                                                                                   |
| `ABUSE_CONTACT_EMAIL` | **build.** Where to report abuse or ask for a takedown, which every page's footer offers under Report abuse.                                                                                                                                                                                                                                                                                                                                 |
| `PRIVACY_POLICY_URL`  | **build.** The site's privacy policy, which every page's footer links to: an `https://` address, or a path on the site such as `/privacy`.                                                                                                                                                                                                                                                                                                   |
| `TERMS_URL`           | **build.** The site's terms of use, linked the same way.                                                                                                                                                                                                                                                                                                                                                                                     |
| `SITE_PASSWORD`       | Locks the whole site behind one password. Use a long one: wrong attempts are slowed, not limited.                                                                                                                                                                                                                                                                                                                                            |
| `NEXT_DEPLOYMENT_ID`  | **build.** Names the build, so open tabs offer a reload after a deploy. On Vercel, leave it empty.                                                                                                                                                                                                                                                                                                                                           |

A site's mark and icons are code and files, not settings:

- **Its mark**, which the header and footer show before its name: pass `logo` (an `<svg>` or
  `<img>`, sized to fill a square) to `createRootLayout` in `app/copypaste-app/[lang]/layout.tsx`.
- **Its icons**: the tab's are the host's own `app/favicon.ico`, `app/icon.svg` and
  `app/apple-icon.png`. An installed app's are the app's, unless `public/` holds
  `icon-192.png`, `icon-512.png` and `icon-maskable-512.png` (below the base path, if any), which
  then win.

## Limits

What clips may hold, how long they last, and what one address and the whole site may spend.
[Limits and abuse](limits.md) says what each holds and what to set before opening a site. Each is
optional and read at run time: a change
applies on the next request, with no rebuild, and pages and the CLI learn it from the server
(`GET /api/settings`).

| Variable                    | Default                          | Allowed                          |
| --------------------------- | -------------------------------- | -------------------------------- |
| `CLIP_MAX_TEXT_KB`          | 512                              | 1–640                            |
| `CLIP_MAX_FILE_MB`          | 10                               | 1–4096                           |
| `CLIP_MAX_FILES`            | 10                               | 1–100                            |
| `CLIP_LIFETIMES`            | `15m,1h,1d,7d,in-use`            | 1m–365d, and `in-use`            |
| `CLIP_DEFAULT_LIFETIME`     | `15m`, else the shortest offered | one of `CLIP_LIFETIMES`          |
| `CLIP_KEPT_WHILE_USED_DAYS` | 7                                | 1–365                            |
| `CLIP_FILE_LIFETIME_DAYS`   | 2                                | 1–365                            |
| `LIVE_SYNC_MAX_DEVICES`     | 10                               | 1–100                            |
| `CLIP_MAX_READ_LINKS`       | 1                                | 1–8                              |
| `CLIP_MAX_WRITE_LINKS`      | 1                                | 1–8                              |
| `DATABASE_SIZE_LIMIT_MB`    | no limit                         | 1 or more; a warning logs at 80% |
| `FILE_STORAGE_LIMIT_MB`     | no limit                         | 1 or more                        |
| `CLIENT_ADDRESS_HEADER`     | none                             | a request header's name          |
| `ADDRESS_DAILY_FILES_MB`    | no limit                         | 1 or more                        |
| `ADDRESS_DAILY_CLIPS_MB`    | no limit                         | 1 or more                        |
| `ADDRESS_DAILY_REWRITES_MB` | no limit                         | 1 or more                        |
| `ADDRESS_DAILY_READS_MB`    | no limit, or a tenth of the next | 1 or more                        |
| `SITE_DAILY_READS_MB`       | no cap                           | 1 or more                        |

- `CLIP_MAX_TEXT_KB` also caps the editing history a clip keeps beside its text, at four times
  the limit, from 256 KB to 2 MB: it sets how much one clip takes in the database. Past it the
  clip keeps its text and starts its history anew, which empties the undo history.
- `CLIP_LIFETIMES` lists what a new clip may take, and what its creator may give it later, in the
  order offered: minutes (`m`), hours (`h`) or days (`d`), and `in-use`, which keeps a clip until it
  goes unused for `CLIP_KEPT_WHILE_USED_DAYS`. At least one must expire. The longest caps how far
  any clip's expiry can be extended.
- A clip kept while in use keeps the number of days it was given, whatever the setting becomes.
- `CLIP_MAX_FILES` and the other file settings hold only on a site with a file store: one
  [without files](file-storage.md#a-site-without-files) tells its clients a clip holds none.
- A file is deleted `CLIP_FILE_LIFETIME_DAYS` after its upload completes, even in a clip that
  lasts longer or is kept while in use, so no file is stored for good. It keeps the number of
  days it was given.
- Devices past `LIVE_SYNC_MAX_DEVICES` still open and save the clip; they just don't sync live.
- `CLIP_MAX_READ_LINKS` is how many read-only links a clip's creator may give at once, and
  `CLIP_MAX_WRITE_LINKS` how many write-only links. A clip holding more of a kind since its
  setting was lowered keeps them working and gives no new one of that kind until it holds fewer.
- `DATABASE_SIZE_LIMIT_MB` and `FILE_STORAGE_LIMIT_MB`: see
  [How much the site holds](limits.md#how-much-the-site-holds).
- `CLIENT_ADDRESS_HEADER`: see [The client's address](limits.md#the-clients-address).
- `ADDRESS_DAILY_FILES_MB`, `ADDRESS_DAILY_CLIPS_MB` and `ADDRESS_DAILY_REWRITES_MB`: see
  [What one address may store in a day](limits.md#what-one-address-may-store-in-a-day).
- `ADDRESS_DAILY_READS_MB` and `SITE_DAILY_READS_MB`: see
  [What the site may send in a day](limits.md#what-the-site-may-send-in-a-day).

The ceilings match the database's own checks (`SITE_LIMIT_BOUNDS` in `@copypaste/core`), so no
value in range ever needs a migration.

## Logs

| Variable            | Default     | What it is                                        |
| ------------------- | ----------- | ------------------------------------------------- |
| `LOG_LEVEL`         | `info`      | `debug`, `info`, `warn` or `error`                |
| `LOG_FORMAT`        | `json`      | `json` for a log service, `pretty` for a terminal |
| `OTEL_SERVICE_NAME` | `copypaste` | `service.name` on every line                      |

See [Operations](operations.md#logs).

## Traces

OpenTelemetry's own variables. With an endpoint set, the server sends its spans there over
OTLP/HTTP, with no clip name in them; unset, it makes none.

| Variable                             | Default                 | What it is                                                                                                                                        |
| ------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT`        | none                    | The collector's base URL, e.g. `http://localhost:4318`; spans go to its `/v1/traces`                                                              |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | none                    | The traces' own URL, whole, taken before the one above                                                                                            |
| `OTEL_SDK_DISABLED`                  | `false`                 | `true` turns tracing off                                                                                                                          |
| `OTEL_TRACES_SAMPLER`                | `parentbased_always_on` | Which traces are kept: `parentbased_always_on`, `parentbased_always_off`, `parentbased_traceidratio`, `always_on`, `always_off` or `traceidratio` |
| `OTEL_TRACES_SAMPLER_ARG`            | `1`                     | A `traceidratio` sampler's share of traces kept, from 0 to 1                                                                                      |

The exporter reads `OTEL_EXPORTER_OTLP_HEADERS` (a vendor's API key, say) and OpenTelemetry's
other exporter variables itself. `OTEL_RESOURCE_ATTRIBUTES` adds to every span's resource. The
resource's `service.name` is `OTEL_SERVICE_NAME`, the same as on the log's lines. See
[Operations](operations.md#traces).
