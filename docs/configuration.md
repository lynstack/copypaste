# Configuration

This page is for whoever sets up or runs a CopyPaste site. It lists every environment variable the
app reads, what each holds, and when it is required.

In your project, copy `.env.example` to `.env` (`.env.local` for `next dev`) and fill it in. That
file comments every variable your project's choices read, and the project's `copypaste.config.ts`
maps each setting to its variable. In this repository, the reference host's files are in
`apps/host-next` ([Development](development.md)).

The server reads a variable the first time it needs it, so a missing one breaks only the feature
that uses it. Variables marked **build** are fixed into the build: change one and build again.

| Section                       | Sets                                                    |
| ----------------------------- | ------------------------------------------------------- |
| [Supabase](#supabase)         | The Supabase project, for a site that runs on one       |
| [Database](#database)         | Which database driver, and a database outside Supabase  |
| [Live sync](#live-sync)       | What carries live sync, its keys, our realtime server   |
| [File storage](#file-storage) | The file store's driver                                 |
| [Cleanup](#cleanup)           | The secret the cleanup's scheduler sends                |
| [Site](#site)                 | The address, base path, abuse contact and site password |
| [Limits](#limits)             | What clips may hold and how long they last              |
| [Logs](#logs)                 | The log's level, format and service name                |
| [Traces](#traces)             | OpenTelemetry's exporter and sampler                    |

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

| Variable                      | Required when              | What it is                                                                                                           |
| ----------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_REALTIME_DRIVER` | The site has live sync     | **build.** `supabase` (the project's Realtime) or `copypaste` (our own realtime server), among those the host lists. |
| `REALTIME_SIGNING_KEY`        | The site has live sync     | An ES256 private key (a JWK with `kid`) that signs short-lived channel tokens.                                       |
| `REALTIME_TOPIC_SECRET`       | The site has live sync     | At least 32 random characters. Channel names are hashed with it, so they don't reveal clips.                         |
| `NEXT_PUBLIC_REALTIME_URL`    | The driver is `copypaste`  | **build.** The realtime server as browsers reach it, e.g. `wss://realtime.example.com`.                              |
| `REALTIME_SERVER_SECRET`      | The driver is `copypaste`  | 32+ random characters the app uses to post announcements. Same value on both servers.                                |
| `REALTIME_INTERNAL_URL`       | Optional, with `copypaste` | The realtime server as the app's server reaches it, e.g. `http://realtime:27101`.                                    |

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
| No       | `CLIENT_ADDRESS_HEADER`, `REALTIME_ADDRESS_MAX_CONNECTIONS`, `REALTIME_ADDRESS_DAILY_MB`, `REALTIME_DAILY_MB` | [What live sync may send in a day](#what-live-sync-may-send-in-a-day).                                                                                   |
| No       | `PORT` (default 27101)                                                                                        | In this repository only: the port it listens on.                                                                                                         |

[What our server holds](architecture/live-sync.md#what-our-server-holds) says what these limits
bound, and what the server bounds without a setting.

When you rotate the signing key, update `REALTIME_PUBLIC_KEY` too. Until then, the server refuses
every token and pages save without live sync.

### What live sync may send in a day

What one device types goes to every other on its clip, so a script with a few connections can make
the server send gigabytes a minute. Where the host charges for bandwidth, set all four; unset, as by
default, the server holds no one to any.

- **`CLIENT_ADDRESS_HEADER`**: the request header the proxy before the realtime server writes each
  client's address in, which no client can write itself: `fly-client-ip` on Fly.io (whose
  `x-forwarded-for` ends in the app's own address), else as for the app
  ([Which header](#what-one-address-may-store-in-a-day)). The two limits on an address need it. An
  IPv6 address counts by its /64, and requests without the header count as one address.
- **`REALTIME_ADDRESS_MAX_CONNECTIONS`**: the connections one address may hold at once. Each page
  open on a clip is one, so an office or a mobile carrier behind one address shares them.
- **`REALTIME_ADDRESS_DAILY_MB`**: the MB (1,000,000 bytes) sent in a UTC day on one address's
  account. It must be below the next.
- **`REALTIME_DAILY_MB`**: the MB the server sends in a UTC day in all, which bounds the bill. Past
  it, **no one has live sync** until the next day. Addresses that each spend their own amount reach
  it together.

A public site on a small plan may start at 30, 300 and 2000. Past a limit, a page says live sync is
paused and why, still saves, and offers Check for changes. The counts include about 100 bytes a
message for what the network adds, and leave out handshakes, refusals and answers over HTTP, which
the proxy's rate limit bounds. They are kept in memory, so a server started again starts the
day anew.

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

| Variable              | What it is                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`            | **build.** The site's address, e.g. `https://paste.example.com`, which link previews, `sitemap.xml` and `robots.txt` name. On Vercel, leave it empty.      |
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
| `CLIP_MAX_READ_LINKS`       | 1                                | 1–8                              |
| `CLIP_MAX_WRITE_LINKS`      | 1                                | 1–8                              |
| `DATABASE_SIZE_LIMIT_MB`    | no limit                         | 1 or more; a warning logs at 80% |
| `FILE_STORAGE_LIMIT_MB`     | no limit                         | 1 or more                        |
| `CLIENT_ADDRESS_HEADER`     | none                             | a request header's name          |
| `ADDRESS_DAILY_FILES_MB`    | 500                              | 1 or more                        |
| `ADDRESS_DAILY_CLIPS_MB`    | 50                               | 1 or more                        |
| `ADDRESS_DAILY_REWRITES_MB` | 150                              | 1 or more                        |
| `ADDRESS_DAILY_READS_MB`    | 150, or a tenth of the next      | 1 or more                        |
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
- `DATABASE_SIZE_LIMIT_MB`: see [The database's size limit](#the-databases-size-limit).
- `FILE_STORAGE_LIMIT_MB`: see [The file storage ceiling](#the-file-storage-ceiling).
- `CLIENT_ADDRESS_HEADER` and the `ADDRESS_DAILY_…` amounts: see
  [What one address may store in a day](#what-one-address-may-store-in-a-day).
- `ADDRESS_DAILY_READS_MB` and `SITE_DAILY_READS_MB`: see
  [What the site may send in a day](#what-the-site-may-send-in-a-day).

The ceilings match the database's own checks (`SITE_LIMIT_BOUNDS` in `@copypaste/core`), so no
value in range ever needs a migration.

### The database's size limit

`DATABASE_SIZE_LIMIT_MB` is the size your database may reach. Unset, the site holds it to none:
the cleanup never warns, and clips are made until the database itself has no room, when every save
fails.

- Once the database holds 80% of it, the daily cleanup logs a warning (`database_near_limit`).
- Once it holds 90%, no new clip is made (`siteFull`): the page says the site has no room, and
  keeps the text unsaved in the editor. Clips that exist still save, into the room left.

**What counts.** The database's own size on disk (`pg_database_size`), with everything in it.
Postgres reuses the room of what expired, but seldom gives it back to the disk, so a database that
reached the mark can stay there after its clips are gone, until it is vacuumed in full:

- **With `pg_cron`, as on Supabase**, that happens [every night](operations.md#nightly-vacuum).
  Clips are made again the next day at the latest, if what is left is under the mark.
- **On any other Postgres**, run the same statement yourself, or give the database more room.

**What to set.** The size your plan allows, or the disk you give a database of your own.
On Supabase Free, set 500: an organization that stays past it may have its projects' API refused.

### What one address may store in a day

A ceiling says how much the site holds, not who fills it: without more, one visitor can take all
of it with a few large clips or uploads. `CLIENT_ADDRESS_HEADER` names the request header your
reverse proxy writes each client's address in. With it set, each address has three amounts a day
(UTC), and a write past one is refused (`addressBudgetSpent`) until the next day:

- **`ADDRESS_DAILY_FILES_MB`**: its uploads, each by the size it registers, uploaded or not. An
  upload withdrawn or failed is not given back.
- **`ADDRESS_DAILY_CLIPS_MB`**: what its writes add to what clips store in the database. A new
  clip spends its text and state, and 1 KB for its row; an update appended, or an entry sent by a
  write-only link, its own size; a save of the whole text or an encryption change, what it makes
  the clip larger by; a file registered, its name and type, and 1 KB. The page saves what is
  typed as updates, so an address past its day saves no more typing, deletions included, until
  the next day.
- **`ADDRESS_DAILY_REWRITES_MB`**: all its saves of a clip's whole text write, whether or not the
  clip grows. The database keeps each version a save replaced until it is vacuumed, so one clip
  saved again and again at one size would fill it. A save that deletes text, a fold of the updates
  and an encryption change each write the whole text and its history. The default takes about 40
  such saves of the largest clip of the default site, and over 300 of a short text with the
  longest history. Past it, text added is still saved until the clip holds as many updates as it
  may, and text deleted isn't, nor what is typed after it on that page, until the next day.

The page says so, and keeps text it couldn't save in the editor.

**Which header.** One no client can write itself:

| In front of the app           | Header                                                            |
| ----------------------------- | ----------------------------------------------------------------- |
| Vercel                        | `x-forwarded-for`                                                 |
| Caddy (the self-hosted stack) | `x-forwarded-for`: Caddy drops the one a client sends             |
| nginx                         | `x-real-ip`, set by `proxy_set_header X-Real-IP $remote_addr`     |
| Cloudflare before any of them | `cf-connecting-ip`, with the server reachable by Cloudflare alone |

The server reads the header's last entry, which is the proxy's own. With another proxy or a CDN
in front of that one, the last entry is the CDN's address, and every visitor shares a few
budgets: name the header the first proxy writes instead. A request without the header, or with a
value that is no address, spends from one budget every such request shares: when everyone is
refused early in the day, the header is the wrong one.

**What it leaves open.**

- Devices behind one address (an office, a mobile carrier) share its budget.
- An IPv6 address counts by its /64. Someone who holds many addresses has as many budgets, so the
  ceilings above still decide how much the site holds.
- Each amount counts the bytes a write stores, not the write: an update of a few bytes, a setting changed
  or a link given each make a row for next to nothing spent. How many writes an address makes is
  still the [rate limit](operations.md#rate-limiting)'s, which is the host's.
- An amount below the site's largest file, or its largest clip, refuses that file or clip from
  everyone.

**What is stored.** For each address and day, a hash of the two and the bytes spent of each
amount, those it was sent among them, deleted by the cleanup once the day is over. No row names a clip. The hash keeps the address out of the
table, but whoever reads the database can find an address by hashing each in turn.

### What the site may send in a day

A database host counts what the database sends, and a clip opened again and again spends it: the
largest clip of the default site is 3.3 MB a load, so some 1,500 loads send the 5 GB a Supabase
Free organization may send in a month. Past it, Supabase may refuse the API of every project of
the organization until its next billing cycle. With `CLIENT_ADDRESS_HEADER` set
([which header](#what-one-address-may-store-in-a-day)), clips are counted as they are sent, by day
(UTC):

- **`ADDRESS_DAILY_READS_MB`**: what one address may be sent. Past it, it opens no clip until the
  next day (`addressReadsSpent`). Unset, 150, which keeps one address within Supabase Free's month;
  or a tenth of the site's amount below, where that is less.
- **`SITE_DAILY_READS_MB`**: what every address together may be sent. Past it, **no one opens a
  clip** until the next day (`siteReadsSpent`): a day lost, rather than the rest of the month. Unset,
  the site has no cap. On Supabase Free, set 120, which leaves a quarter of the month for what isn't
  counted.

The site's amount needs `CLIENT_ADDRESS_HEADER`, and an address's must be below it, or one visitor
would close the site to everyone: a request that stores or reads a clip fails while either is not so.
An address counts toward the site's up to its own, whatever more it is sent, so with the default
share it takes ten that each spend their day to close the site until the next.

**What counts.** All of a clip the database sends for a request: its text and history, its files'
names, its row. A load, by its name or a read-only link; a reveal, which reads the clip twice; what a
save brings back of the changes others made; and the entries a write-only link sent. A save, a
deletion, or a load of a clip unchanged since the page last loaded it (304) reads the clip without
its text, a kilobyte or a few, which counts too but is refused differently, below.

**What a person meets.** A clip that doesn't open says why. One already open stays on screen, and is
still saved and deleted: the site's day never refuses that, and an address's only past four times
its amount. A save that others' changes came before is refused, as it would bring them back: its
text is held unsaved, as any the site has no room for
([Saving](architecture/saving.md#no-room-for-now)). A burn-after-read clip isn't burned by a reveal
that is refused; a reader whose response was lost may ask three times for what they burned, whatever
was spent. `copypaste watch` ends.

**What it leaves open.**

- Someone with many addresses: each may be sent four times its amount in clips without their text,
  the site's day spent or not. The [rate limit](operations.md#rate-limiting) slows them.
- A new clip, which its creator is sent back as they sent it: `ADDRESS_DAILY_CLIPS_MB` bounds it.
- Files, which the store sends on its own links, and live sync, which the realtime server relays.
- Loads at the same moment from several addresses may pass the site's amount by what they send.

### The file storage ceiling

`FILE_STORAGE_LIMIT_MB` caps what the store holds of every clip's files together, so it bounds
the store's bill. Past the cap, a new upload is refused (`storageFull`) until files go. Unset, there
is no cap.

**What it covers.** Each file kept, and each stored object the cleanup hasn't deleted yet.

**A deleted or unconfirmed file still counts for about a day.**

- An upload counts by the size it declared, confirmed or not, until the cleanup that runs a day
  past its 30-minute deadline. Its link may write the object again until then.
- A confirmed file is a copy of its upload, so it counts twice until that cleanup. On a daily
  cleanup, that is up to a day more.
- A file that expired, or a burned clip's file, counts until the cleanup deletes its object.
- Removing a file or a clip deletes its stored objects at once and gives their room back. The
  upload's own room is the exception: it is kept as long as above.

The store may hold more than the cap for a while: the copies made while confirming are counted,
but not checked against the cap.

**What to set.** Below what your store's plan holds, with room for the above: 8000 leaves it
within R2's free 10 GB. On Supabase Storage's free plan (1 GB), set 800.

[Files and the cleanup](architecture/concurrency.md#files-and-the-cleanup) describes the
mechanism.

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
