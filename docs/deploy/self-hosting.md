# Self-hosting

This page is for an operator who wants the whole app on one server with Docker Compose, with no
Supabase, Cloudflare or other third-party service. It covers installing, settings, the rate
limit, updates, backups and stopping. `infra/docker/selfhost.yml` runs:

| Service    | What it does                                                              |
| ---------- | ------------------------------------------------------------------------- |
| `caddy`    | The only way in, on ports 80 and 443. Gets and renews HTTPS certificates. |
| `app`      | The Next.js app.                                                          |
| `realtime` | Our live-sync server (`apps/realtime-node`).                              |
| `db`       | Postgres.                                                                 |
| `s3`       | SeaweedFS, an S3-compatible file store.                                   |
| `cleanup`  | Calls the app's [cleanup](../operations.md#cleanup).                      |

It runs from a checkout of this repository: Compose builds the app's and the realtime server's
images from its sources (`apps/host-next/Dockerfile`, `apps/realtime-node/Dockerfile`), unlike
the other options, which deploy a project of their own on the published package.

## Install

1. Point three host names at the server: the site, and the same name with `realtime.` and
   `files.` in front. For example `paste.example.com`, `realtime.paste.example.com` and
   `files.paste.example.com`. Open ports 80 and 443.
2. On the server, with Node 26, pnpm and Docker, check out the repository and install its
   scripts' dependencies:

   ```sh
   git clone https://github.com/lynstack/copypaste.git && cd copypaste
   pnpm install
   ```

3. Write the settings and new secrets:

   ```sh
   pnpm selfhost:init paste.example.com
   ```

   This writes `infra/docker/.local/selfhost.env`, readable by you alone. It refuses to
   overwrite an existing file. Keep a copy of it ([Back up](#back-up)).

4. Start everything:

   ```sh
   pnpm selfhost:up
   ```

   This builds the images, migrates the database, creates the app's database login and the
   files bucket, and starts the rest.

## Settings

Optional settings go in the same `selfhost.env`: `SITE_PASSWORD`, `COPYPASTE_BASE_PATH`,
`ABUSE_CONTACT_EMAIL`, `LOG_LEVEL`, `LOG_FORMAT`, the [limits](../configuration.md#limits), and
the realtime server's: `REALTIME_MAX_CONNECTIONS`, `REALTIME_MAX_CHANNEL_MEMBERS`,
`REALTIME_ADDRESS_MAX_CONNECTIONS`, `REALTIME_ADDRESS_DAILY_MB` and `REALTIME_DAILY_MB`
([Our realtime server](../configuration.md#our-realtime-server)). Wrap
a value that holds `$` or ` #` in single quotes, or Compose cuts it short. Run `pnpm selfhost:up`
again to apply a change.

Set `DATABASE_SIZE_LIMIT_MB` to the disk you give Postgres. Its default, 500, is Supabase Free's
limit: past 400 MB the cleanup would warn (`database_near_limit`) on every run, and past 450 MB
the site would make no new clip. Set
`FILE_STORAGE_LIMIT_MB` to well under the disk you give the store
([The file storage ceiling](../configuration.md#the-file-storage-ceiling)).

Set `CLIENT_ADDRESS_HEADER=x-forwarded-for` in `.local/selfhost.env`, so one visitor can't fill
the database or the store with a few large clips or uploads: Caddy writes each client's address there
([What one address may store in a day](../configuration.md#what-one-address-may-store-in-a-day)).
With a CDN in front of Caddy, name the CDN's own header instead.

## Rate limit

The stack has none: Caddy passes every request on. Without one, anyone can guess clip names and
`SITE_PASSWORD` as fast as the server responds (a wrong password waits a second, but per
request, not per client), and make clips and upload files with no bound. Put one in front
before opening the site to the public, at least as loose as
[Operations](../operations.md#rate-limiting) says:

- a CDN or proxy in front of the server, such as a Cloudflare rate-limiting rule on `/api/`;
- or Caddy built with the
  [caddy-ratelimit](https://github.com/mholt/caddy-ratelimit) module (by `xcaddy`), its image
  set in a Compose override file, and a `rate_limit` block in `infra/docker/selfhost/Caddyfile`
  keyed by `{remote_host}`.

## Update

In the checkout, take the new version and build it again:

```sh
git pull && pnpm install && pnpm selfhost:up
```

## Back up

Keep a copy of `infra/docker/.local/selfhost.env` somewhere safe, once. The database and
the store are locked with it. The database's lock is the `POSTGRES_PASSWORD` in the file, and a
new file can't open it.

A copy of the live volumes may catch Postgres halfway through a write, and a file deleted between
the two copies. So pause the app and the cleanup, dump the database and copy the files, then
start them again:

```sh
docker compose -p copypaste stop app cleanup
docker compose -p copypaste exec -T db pg_dump -U postgres -d copypaste -Fc > copypaste.dump
docker run --rm -v copypaste_s3-data:/data:ro -v "$PWD":/backup alpine:3.23 \
  tar czf /backup/copypaste-files.tar.gz -C /data .
docker compose -p copypaste start app cleanup
```

Open devices keep their text while the app is paused, and save it once it is back.

To restore, on a server set up with the same `selfhost.env` and `pnpm selfhost:up`:

```sh
docker compose -p copypaste stop app cleanup s3
docker compose -p copypaste exec -T db \
  pg_restore -U postgres -d copypaste --clean --if-exists --single-transaction < copypaste.dump
docker run --rm -v copypaste_s3-data:/data -v "$PWD":/backup alpine:3.23 \
  sh -c 'find /data -mindepth 1 -delete && tar xzf /backup/copypaste-files.tar.gz -C /data'
docker compose -p copypaste start s3 app cleanup
```

## Stop

```sh
pnpm selfhost:down              # stop
pnpm selfhost:down --volumes    # stop and delete every clip, file and certificate
```

Deleting the volumes also deletes Caddy's certificates, which it then requests again. Let's
Encrypt limits how often.

## Try it on localhost

`pnpm selfhost:init localhost` serves `https://localhost`. Caddy signs its certificate with a
local authority of its own. To trust it, copy the authority out and add it to your system's
trusted roots:

```sh
docker compose -p copypaste cp caddy:/data/caddy/pki/authorities/local/root.crt .
```

## How it is wired

- Inside the Compose network, the app reaches Postgres, the file store and the realtime server
  by service name.
- Browsers reach the realtime server and files only through Caddy. Caddy refuses the realtime
  server's internal `/broadcast` endpoint from outside.
- Caddy sends `Strict-Transport-Security` (two years, subdomains included; not on `localhost`),
  so browsers never request a clip's URL over plain HTTP.
- Caddy logs one access line per request (method, status, timing and address), and leaves out
  request paths and headers, which can hold a clip name typed by hand, link signatures and the
  unlock cookie, and the response's headers.
- The app's container is healthy once it reaches Postgres and the file store
  (`GET /api/health`, [Operations](../operations.md#health-check)).
- Each service runs as one instance. The realtime server keeps its state in memory, so it can't
  run as several yet.
