# Deploy to Vercel

This page is for an operator putting a CopyPaste site on Vercel. It walks through the Supabase
project, the file store, the Vercel project and what to do after the first deploy, in the order
you do them. CopyPaste on Vercel uses a Supabase project for the database and live sync, and
Cloudflare R2 (or any S3-compatible store) for files.

## Your project

1. Generate the site as a project of your own:

   ```sh
   pnpm create @lynstack/copypaste my-paste --runtime vercel
   ```

   It asks the rest (or take each from a flag: `--db`, `--storage`, `--realtime`,
   `--package-manager`).

2. In the project, install its dependencies: `npm install` (`pnpm install` with pnpm).
3. Push it to a repository of yours.

The steps below run in that project; its README lists them too.

## 1. Supabase

Keep each value this section makes: [step 3](#3-vercel) says which variable takes it.

1. Create a Supabase project.
2. Apply the migrations, with the project's connection string as `postgres` (**Connect →
   Direct connection**, or the session pooler on IPv4) and `?sslmode=require`:

   ```sh
   DATABASE_URL='postgresql://postgres:…@db.<ref>.supabase.co:5432/postgres?sslmode=require' \
     npm run db:migrate
   ```

   With pnpm, `pnpm db:migrate`. It records each migration it applies, so a later run applies only
   new ones ([Database](../database.md#migrations)).

3. Under **Project settings → Data API**, add `copypaste` to **Exposed schemas**. The app's
   tables and functions live in that schema. Add it only after the migrations ran: the API
   stops serving while a listed schema is missing.
4. For live sync, generate a signing key:

   ```sh
   npx supabase gen signing-key --algorithm ES256
   ```

   Import it under **Settings → JWT Keys → Create Standby Key**, then rotate to it. Skip this
   step for a site without live sync.

5. Under **Project settings → API Keys**, take the publishable key (`sb_publishable_…`) and
   create a secret key (`sb_secret_…`) for the app.

The migrations also create a private `clip-files` Storage bucket. Use it if files live in
Supabase Storage; delete it otherwise.

## 2. File storage

Set up a bucket as [File storage](../file-storage.md) describes, Cloudflare R2 or another, and
name its driver (`STORAGE_DRIVER=s3`). A host made with `--storage none` skips this step: the
site takes no files ([A site without files](../file-storage.md#a-site-without-files)).

## 3. Vercel

1. Import your project's repository.
2. Add the environment variables below. [Configuration](../configuration.md) describes each, and
   lists the optional ones.

   | Variable                               | Where its value comes from                                                                                                           |
   | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
   | `NEXT_PUBLIC_SUPABASE_URL`             | The Supabase project's URL                                                                                                           |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The publishable key of step 1.5. For live sync only                                                                                  |
   | `SUPABASE_SECRET_KEY`                  | The secret key of step 1.5                                                                                                           |
   | `NEXT_PUBLIC_REALTIME_DRIVER`          | `supabase`, for live sync. Unset or `none`, the site runs without it                                                                 |
   | `REALTIME_SIGNING_KEY`                 | The signing key of step 1.4, the whole JSON. For live sync only                                                                      |
   | `REALTIME_TOPIC_SECRET`                | Generate it: `openssl rand -base64 32`. For live sync only                                                                           |
   | `CRON_SECRET`                          | Generate it: `openssl rand -base64 32`                                                                                               |
   | `STORAGE_DRIVER` and the `S3_*`        | The store of [step 2](#2-file-storage). Not on a site without files                                                                  |
   | `CLIENT_ADDRESS_HEADER`                | `x-forwarded-for`, to hold each address to a daily budget ([Configuration](../configuration.md#what-one-address-may-store-in-a-day)) |

   Leave `SITE_URL` and `NEXT_DEPLOYMENT_ID` empty: the app reads Vercel's own.

3. Set the project's Function Region (Settings -> Functions) to the one nearest your database,
   since every API request reaches it. The host's `vercel.json` sets no region, so the functions
   otherwise run in Vercel's default.
4. Turn on **Web Analytics** (the Analytics tab) and **Speed Insights** (the Speed Insights tab),
   if you want them.
5. Deploy.

The host's `vercel.json` schedules the [cleanup](../operations.md#cleanup) once a day.

The proxy runs on every request, static files included, as a function invocation: count that
against your plan's invocations. [Embedding](../embedding.md#mount-it) says why it takes no
`matcher`.

## 4. Limits on a free plan

No limit on what the site holds is set by default. On Supabase Free, set `DATABASE_SIZE_LIMIT_MB` to
500, and with files on R2's free 10 GB, `FILE_STORAGE_LIMIT_MB` to 8000
([Configuration](../configuration.md#the-databases-size-limit)).

On Supabase Free, set `SITE_DAILY_READS_MB` to 120 beside `CLIENT_ADDRESS_HEADER`, so that a few
visitors can't spend the month's 5 GB of egress in an afternoon
([Configuration](../configuration.md#what-the-site-may-send-in-a-day)).

Supabase's Realtime counts against the same organization's quotas as the database. A public site
can keep the two apart by running live sync on our own server instead:

1. Generate the host with `--realtime copypaste`, and set `NEXT_PUBLIC_REALTIME_DRIVER=copypaste`,
   `NEXT_PUBLIC_REALTIME_URL` and `REALTIME_SERVER_SECRET` on Vercel
   ([Live sync](../configuration.md#live-sync)).
2. Run `ghcr.io/lynstack/copypaste-realtime-node:<version>`, the version of `@lynstack/copypaste`
   your host installs, on any host that keeps one container running, as a single instance: its
   channels live in memory. A host that puts an idle container to sleep drops live sync with it. On
   Fly.io, for example, with this `fly.toml`:

   ```toml
   app = "my-paste-realtime"
   primary_region = "sin"

   [build]
   image = "ghcr.io/lynstack/copypaste-realtime-node:<version>"

   [env]
   CLIENT_ADDRESS_HEADER = "fly-client-ip"
   REALTIME_ADDRESS_MAX_CONNECTIONS = "30"
   REALTIME_ADDRESS_DAILY_MB = "300"
   REALTIME_DAILY_MB = "2000"

   [http_service]
   internal_port = 27101
   force_https = true
   auto_stop_machines = "off"

   [http_service.concurrency]
   type = "connections"
   soft_limit = 2000

   [[http_service.checks]]
   path = "/health"
   interval = "30s"
   timeout = "5s"

   [[vm]]
   size = "shared-cpu-1x"
   memory = "256mb"
   ```

   `REALTIME_PUBLIC_KEY` and `REALTIME_SERVER_SECRET` go in with `fly secrets set`. Deploy with
   `fly deploy --ha=false`: by default Fly.io starts a spare machine, and devices on two machines
   never hear each other, each with a day's amount of its own.

3. Set the limits above, as the host bills what the server sends
   ([What live sync may send in a day](../configuration.md#what-live-sync-may-send-in-a-day)).

Files on Cloudflare R2 are billed past its free operations, and an upload link may be used again
until it expires. Put a proxy before the bucket (`S3_PUBLIC_URL`,
[File storage](../file-storage.md#cloudflare-r2)), such as
[s3-proxy](https://github.com/lynstack/s3-proxy) on Cloudflare Workers, whose free plan stops at
100,000 requests a day, with a rate limiting rule on its host name.

## 5. Rate limit

Add one Vercel Firewall rule: 1,000 requests a minute per IP to anything under `/api/`. On Hobby,
which includes a million function invocations a month, hold each IP to 600 requests in 10 minutes
instead, on every path, as the proxy runs on each: at 1,000 a minute, one IP spends the month in 17
hours. An office behind one IP may meet that limit: raise it if people are refused. See
[Operations](../operations.md#rate-limiting).

## 6. After the first deploy

Once the app runs:

1. With live sync, turn off **Allow public access** in the Supabase project's **Realtime
   Settings**.
2. Under **Project settings → API Keys**, deactivate the legacy `anon` and `service_role` keys.
   The app uses neither, and nothing else should hold them.

## Try it locally first

In your project, copy `.env.example` to `.env.local`, fill in the same values, and run
`npm run dev` (`pnpm dev` with pnpm).
