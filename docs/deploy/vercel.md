# Deploy to Vercel

CopyPaste on Vercel uses a Supabase project for the database and live sync, and Cloudflare R2
(or any S3-compatible store) for files.

## Your project

Generate the site as a project of your own, and push it to a repository of yours:

```sh
pnpm create @lynstack/copypaste my-paste --runtime vercel
```

It asks the rest (or take each from a flag: `--db`, `--realtime`, `--package-manager`). The
steps below run in that project; its README lists them too.

## 1. Supabase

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

   Import it under **Settings → JWT Keys → Create Standby Key**, then rotate to it. Once the
   app is deployed, turn off **Allow public access** in **Realtime Settings**.

5. Under **Project settings → API Keys**, take the publishable key (`sb_publishable_…`) and
   create a secret key (`sb_secret_…`) for the app. It uses no legacy `anon` or `service_role`
   key: once it runs, deactivate them on the same page, as nothing else should hold them.

The migrations also create a private `clip-files` Storage bucket. Use it if files live in
Supabase Storage; delete it otherwise.

## 2. File storage

Set up a bucket as [File storage](../file-storage.md) describes, Cloudflare R2 or another.

## 3. Vercel

1. Import your project's repository.
2. Add the environment variables from [Configuration](../configuration.md). Leave `SITE_URL`
   and `NEXT_DEPLOYMENT_ID` empty: the app reads Vercel's own.
3. Turn on **Web Analytics** (the Analytics tab) and **Speed Insights** (the Speed Insights tab),
   if you want them.
4. Deploy.

Its `vercel.json` schedules the [cleanup](../operations.md#cleanup) once a day. It sets
no region, so the functions run in Vercel's default: set the project's Function Region (Settings
-> Functions) to the one nearest your database, since every API request reaches it.

The proxy runs on every request, static files included, as a function invocation: it has no
`matcher`, as no static one covers every spelling of the app's paths that would skip the site
lock, nor depends on whether `SITE_PASSWORD` is set ([Embedding](../embedding.md#mount-it)). Count
that against your plan's invocations.

## 4. Rate limit

Add one Vercel Firewall rule: 1,000 requests a minute per IP to anything under `/api/`. See
[Operations](../operations.md#rate-limiting).

## Try it locally first

In your project, copy `.env.example` to `.env.local`, fill in the same values, and run
`npm run dev` (`pnpm dev` with pnpm).
