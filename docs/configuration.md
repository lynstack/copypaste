# Configuration

CopyPaste reads its settings from environment variables. In your project, copy `.env.example`
to `.env` (`.env.local` for `next dev`) and fill it in: the file comments every variable the
project's choices read, and its `copypaste.config.ts` maps each setting to its variable. In this
repository, the reference host's are in `apps/host-next` ([Development](development.md)).

The server reads a variable the first time it needs it, so a missing one breaks only the feature
that uses it. Variables marked **build** are fixed into the build: change one and build again.

## Supabase

A Supabase project's settings: the default database driver, `postgrest`, reaches its API, and
the default live sync is its Realtime.

| Variable                               | What it is                                                                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | **build.** The Supabase project's URL.                                                                                                                                                                          |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **build.** The project's publishable key, `sb_publishable_…`. The browser uses it only to join live-sync channels.                                                                                              |
| `SUPABASE_SECRET_KEY`                  | Server only. A secret key, `sb_secret_…`. Every read and write of a clip goes through it, unless `POSTGREST_URL` or `DB_DRIVER=postgres` names another API; live sync's announcements to Supabase Realtime too. |

The Supabase variables are not needed with `DB_DRIVER=postgres` (or `POSTGREST_URL`) and
`NEXT_PUBLIC_REALTIME_DRIVER=copypaste`; see [Without Supabase](#without-supabase).

## File storage

| Variable         | What it is                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `STORAGE_DRIVER` | The file store's API: `s3` (default, the only one), with the `S3_*` settings it requires. |

See [File storage](file-storage.md) for each store's settings.

## Cleanup

| Variable      | What it is                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `CRON_SECRET` | At least 32 random characters the cleanup's scheduler sends as a Bearer token. Unset, the cleanup is off. |

## Live sync

Leave both empty to run without live sync. Pages still save and load.

| Variable                | What it is                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `REALTIME_SIGNING_KEY`  | An ES256 private key (a JWK with `kid`) that signs short-lived channel tokens.               |
| `REALTIME_TOPIC_SECRET` | At least 32 random characters. Channel names are hashed with it, so they don't reveal clips. |

Generate the key with `npx supabase gen signing-key --algorithm ES256` and the secret with
`openssl rand -base64 32`.

## Site

| Variable              | What it is                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`            | **build.** The site's address, e.g. `https://paste.example.com`. On Vercel, leave it empty.                                                                |
| `COPYPASTE_BASE_PATH` | **build.** Mounts the app below a path, e.g. `/paste`, its scripts and styles too: a proxy in front forwards that one path. See [Embedding](embedding.md). |
| `ABUSE_CONTACT_EMAIL` | **build.** Where to report abuse or ask for a takedown, shown in every page's footer.                                                                      |
| `SITE_PASSWORD`       | Locks the whole site behind one password. Use a long one: wrong attempts are slowed, not limited.                                                          |
| `NEXT_DEPLOYMENT_ID`  | **build.** Names the build, so open tabs offer a reload after a deploy. On Vercel, leave it empty.                                                         |

## Limits

What clips may hold and how long they last. Each is optional and read at run time: a change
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
| `CLIP_MAX_LINKS_PER_KIND`   | 1                                | 1–8                              |
| `DATABASE_SIZE_LIMIT_MB`    | 500                              | 1 or more; a warning logs at 80% |
| `FILE_STORAGE_LIMIT_MB`     | 8000                             | 1 or more                        |

- `CLIP_LIFETIMES` lists what a new clip may take, and what its creator may give it later, in the
  order offered: minutes (`m`), hours (`h`) or days (`d`), and `in-use`, which keeps a clip until it
  goes unused for `CLIP_KEPT_WHILE_USED_DAYS`. At least one must expire. The longest caps how far
  any clip's expiry can be extended.
- A clip kept while in use keeps the number of days it was given, whatever the setting becomes.
- A file is deleted `CLIP_FILE_LIFETIME_DAYS` after its upload completes, even in a clip that
  lasts longer or is kept while in use, so no file is stored for good. It keeps the number of
  days it was given.
- Devices past `LIVE_SYNC_MAX_DEVICES` still open and save the clip; they just don't sync live.
- `CLIP_MAX_LINKS_PER_KIND` is how many read-only links a clip's creator may give at once, and as
  many write-only links. A clip holding more since the setting was lowered keeps them working and
  gives no new one until it holds fewer.
- `DATABASE_SIZE_LIMIT_MB` only sets when the cleanup warns. 500 is Supabase Free's limit.
- `FILE_STORAGE_LIMIT_MB` caps what the store holds of every clip's files, so it bounds the store's
  bill. It counts each file kept, and each object the cleanup hasn't deleted yet: an upload, by the
  size it declared, until the cleanup a day past its 30-minute deadline, even once its file is
  confirmed, as its link may write it again until then; a confirmation's copy; a file that expired,
  or a burned clip's. So a confirmed file counts twice until then, and up to a day more on a daily
  cleanup. Removing a file or a clip deletes its stored objects at once, and gives their room back,
  but for its upload's, which keeps its room as long. Past the cap, a new upload is refused
  (`storageFull`) until files go. The store may hold more for a while: copies made while confirming,
  counted but not checked against the cap. 8000 leaves room for that within R2's free 10 GB. On
  Supabase Storage's free plan (1 GB), set 800.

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
other exporter variables itself; `OTEL_RESOURCE_ATTRIBUTES` adds to every span's resource, whose
`service.name` is `OTEL_SERVICE_NAME`'s, as the logs'. See [Operations](operations.md#traces).

## Without Supabase

| Variable                      | What it is                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DB_DRIVER`                   | `postgrest` (default) or `postgres`, among the drivers the host lists. See [Database](database.md).                                              |
| `POSTGREST_URL`               | With `postgrest`, optional: a PostgREST API's REST root in place of the Supabase project's `/rest/v1`.                                           |
| `POSTGREST_TOKEN`             | With `POSTGREST_URL`: a JWT whose role is `service_role`, sent as the Bearer token.                                                              |
| `POSTGREST_API_KEY`           | With `POSTGREST_URL`, optional: the `apikey` header a gateway in front of the API asks for.                                                      |
| `DATABASE_URL`                | With `postgres`: the connection string, for a user that may `set role service_role`.                                                             |
| `DATABASE_POOL_MAX`           | With `postgres`, optional: the most connections each server process holds, 1–1000. Default 10.                                                   |
| `DATABASE_POOLER`             | With `postgres`, optional: `session` (default) or `transaction`, behind a transaction pooler. See [Database](database.md#poolers).               |
| `NEXT_PUBLIC_REALTIME_DRIVER` | **build.** `supabase` (default) or `copypaste`, our own realtime server, among those the host lists. See [Live sync](architecture/live-sync.md). |
| `NEXT_PUBLIC_REALTIME_URL`    | **build.** With `copypaste`: the realtime server as browsers reach it, e.g. `wss://realtime.example.com`.                                        |
| `REALTIME_SERVER_SECRET`      | With `copypaste`: 32+ random characters the app uses to post announcements. Same value on both servers.                                          |
| `REALTIME_INTERNAL_URL`       | With `copypaste`, optional: the realtime server as the app's server reaches it, e.g. `http://realtime:27101`.                                    |

Our realtime server reads its own settings, in your project from `realtime/.env` (its `.env.example`
says what each holds), in this repository from `apps/realtime-node/.env`: `REALTIME_PUBLIC_KEY`, the
public half of the app's `REALTIME_SIGNING_KEY` (the same JSON without `"d"`; a private key is
refused, so the server never holds what signs tokens), the same `REALTIME_SERVER_SECRET`, the log
settings and, in this repository, `PORT` (default 27101). When you rotate the signing key, update
`REALTIME_PUBLIC_KEY` too: until then, the server refuses every token and pages save without live
sync.
