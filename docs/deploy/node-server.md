# Deploy as a Node server

The app as one long-running Node process (Next.js's standalone server), shipped as a container
image, on any host that runs containers (a VPS, Fly.io, Railway, Render, Cloud Run, Coolify, …).
Unlike [Vercel](vercel.md)'s functions, each process serves many requests, so with the
`postgres` driver a few containers share few connections ([Poolers](../database.md#poolers)).
It still needs a database and a file store: a Supabase project, set up
as steps 1 and 2 of [Deploy to Vercel](vercel.md) describe, or any Postgres
(`--db postgres`, [Database](../database.md)) with our realtime server (`--realtime copypaste`).
To run every part on one machine, see [Self-hosting](self-hosting.md) instead.

## Run it

1. Generate the site as a project of your own:

   ```sh
   pnpm create @lynstack/copypaste my-paste --runtime node
   ```

   It asks the rest (or take each from a flag: `--db`, `--realtime`, `--package-manager`).

2. In it, copy `.env.example` to `.env` and fill it in ([Configuration](../configuration.md)).
   Set `SITE_URL` to the site's address, e.g. `https://paste.example.com`. On our realtime
   server, also copy `realtime/.env.example` to `realtime/.env`, with the app's server secret and
   its signing key's public half (the same JSON without `"d"`).
3. Apply the migrations, then build and start:

   ```sh
   docker compose run --rm migrate
   NEXT_DEPLOYMENT_ID=$(git rev-parse --short HEAD) docker compose up --build --detach
   ```

   With the `postgres` driver, the migrations run as the database's superuser, and the app as a
   login of its own you make after the first ([Database](../database.md#drivers)):

   ```sh
   docker compose run --rm -e DATABASE_URL=postgresql://postgres:…@db-host:5432/copypaste migrate
   ```

   This builds the image (its `Dockerfile`) and starts `compose.yml`: the app on port 27100 of
   the host's loopback only, a `cleanup` container that runs the
   [cleanup](../operations.md#cleanup) daily at 03:00 UTC, and our realtime server from its
   image when the project runs it (`realtime/`). Naming the build after the commit makes open
   tabs offer a reload after the next deploy.

4. Put a reverse proxy on the same host in front for HTTPS, `Strict-Transport-Security` and a
   rate limit, such as Caddy (`reverse_proxy localhost:27100`) or a Cloudflare Tunnel. The app's
   port isn't reachable from other machines, so nothing can go around the proxy.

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
