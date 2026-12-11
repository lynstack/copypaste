# Deploy as a Node server

This page is for an operator running CopyPaste in a container on a host of their own: a VPS,
Fly.io, Railway, Render, Cloud Run, Coolify, … It says what the site needs beside the app, then
how to generate, configure, migrate and start it. To run every part on one machine, see
[Self-hosting](self-hosting.md) instead.

The app is one long-running Node process (Next.js's standalone server), shipped as a container
image. Unlike [Vercel](vercel.md)'s functions, each process serves many requests, so with the
`postgres` driver a few containers share few connections ([Poolers](../database.md#poolers)).

The app still needs services beside it. Choose each when you generate the project:

| You need   | Options                                                                                            | Flag                   |
| ---------- | -------------------------------------------------------------------------------------------------- | ---------------------- |
| A database | A Supabase project, set up as [step 1 of Deploy to Vercel](vercel.md#1-supabase) describes         | `--db postgrest`       |
|            | Any Postgres ([Database](../database.md))                                                          | `--db postgres`        |
| Files      | An S3-compatible store, set up as [step 2 of Deploy to Vercel](vercel.md#2-file-storage) describes | `--storage s3`         |
|            | None: the site runs [without files](../file-storage.md#a-site-without-files)                       | `--storage none`       |
| Live sync  | The Supabase project's Realtime                                                                    | `--realtime supabase`  |
|            | [Our realtime server](realtime-server.md)                                                          | `--realtime copypaste` |
|            | None: the site runs [without live sync](../architecture/live-sync.md#without-live-sync)            | `--realtime none`      |

## Run it

1. Generate the site as a project of your own:

   ```sh
   pnpm create @lynstack/copypaste my-paste --runtime node
   ```

   It asks the rest (or take each from a flag: `--db`, `--storage`, `--realtime`,
   `--package-manager`).

2. In it, copy `.env.example` to `.env` and fill it in ([Configuration](../configuration.md)).
   Set `SITE_URL` to the site's address, e.g. `https://paste.example.com`. On our realtime
   server, also copy `realtime/.env.example` to `realtime/.env`, with the app's server secret and
   its signing key's public half (the same JSON without `"d"`).
3. Apply the migrations.
   - With the `postgres` driver, they run as the database's superuser:

     ```sh
     docker compose run --rm -e DATABASE_URL=postgresql://postgres:…@db-host:5432/copypaste migrate
     ```

     After the first run, make the app's own login, the user `DATABASE_URL` names in `.env`
     ([Database](../database.md#drivers) has the SQL).

   - On a Supabase project:

     ```sh
     docker compose run --rm migrate
     ```

4. Build and start:

   ```sh
   NEXT_DEPLOYMENT_ID=$(git rev-parse --short HEAD) docker compose up --build --detach
   ```

   This builds the image (its `Dockerfile`) and starts `compose.yml`:
   - the app, on port 27100 of the host's loopback only;
   - a `cleanup` container, which calls the [cleanup](../operations.md#cleanup) on its schedule;
   - our realtime server from its image, when the project runs it (`realtime/`).

   Naming the build after the commit makes open tabs offer a reload after the next deploy.

5. Put a reverse proxy on the same host in front for HTTPS, `Strict-Transport-Security` and a
   rate limit, such as Caddy, nginx or a Cloudflare Tunnel: [Rate limit](../limits.md#rate-limit) has
   a configuration of each. The app's port isn't reachable from other machines, so nothing can go
   around the proxy. Our realtime server goes behind it too
   ([Run the realtime server](realtime-server.md#behind-your-proxy)).
6. Set `CLIENT_ADDRESS_HEADER` to the header the proxy writes each client's address in, in `.env` and,
   on our realtime server, in `realtime/.env`, with the amounts it holds each address to, and the rest
   of [Before you open a site](../limits.md#before-you-open-a-site).

## Good to know

- Variables marked **build** in [Configuration](../configuration.md) are baked into the image.
  Change one and build again. Compose passes them from `.env` as build arguments.
- The image never contains an `.env` file (`.dockerignore`).
- Uncommitted changes build under the last commit's name, so tabs already open on that commit
  aren't offered a reload.
- Several containers of one image can run behind a load balancer with no shared cache handler:
  the app caches nothing at run time (no `use cache`, revalidation or Server Actions), so each
  serves from its own copy of the build. Give each build its own `NEXT_DEPLOYMENT_ID`: during a
  rolling deploy, Next.js reloads a tab that reaches a container of another build.
- Vercel Web Analytics and Speed Insights load only on Vercel.
