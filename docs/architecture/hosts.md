# Hosts

The app is the packages; a host is the thin project that runs them on one choice of each part
below. Each part is chosen on its own axis, and a choice on one axis is never named after a
choice on another.

| Axis            | What it decides                                 | Today                                               |
| --------------- | ----------------------------------------------- | --------------------------------------------------- |
| Framework       | What routes requests and renders the shell      | Next.js (`@copypaste/next`)                         |
| App runtime     | Where the app's server code runs                | Vercel's functions, a Node server                   |
| Database driver | The API the app reaches Postgres through        | `postgrest`, `postgres`                             |
| Storage driver  | The API the app and the browser reach files by  | `s3`                                                |
| Store           | Which service holds the files, and its settings | R2, AWS S3, Supabase Storage, …                     |
| Realtime driver | The protocol live sync speaks                   | `supabase`, `copypaste`                             |
| Realtime server | What serves that protocol, and where it runs    | Supabase Realtime, `apps/realtime-node` (its image) |
| Operations      | Scheduled cleanup, HTTPS, the rate limit        | Follow from the app runtime                         |

The packages split the framework axis the same way: what any framework's host shares (the config's
types, the proxy's decisions, the version, live-sync and app files' routes, the log's events,
tracing, a URL without the clip name) is `@copypaste/host`, published as
`@lynstack/copypaste/host/*`; a framework's package holds its adapters alone (`@copypaste/next`,
`/next/*`).

## A host is generated

A host isn't written by hand: `@lynstack/create-copypaste` (`pnpm create @lynstack/copypaste`)
writes it from what it is made of: a framework, its runtimes, the drivers of each axis it
installs, and how it is installed (npm or pnpm). Its settings then pick one installed driver of
each axis. The host keeps nothing of the generator's: its files are its owner's, and nothing
writes them again. The files the same for every
host taking them come from the generator's templates; those that differ by choice (the drivers
it lists, package.json, `.env.example`, the Dockerfile and Compose files, `vercel.json`, its
README) from code. `apps/host-next` is one such host, the reference host, installing every
driver, written again by `pnpm generate:host`; a test fails on any file of it the generator
wouldn't write.

The generator lists the combinations it is known to write well, and how each is proven
(`src/combinations.ts`): every driver at once by the end-to-end suites (apps/host-next, and the
same choices as a project of its own on the packed package); `supabase-on-vercel` (npm) and
`self-hosted-on-node` (pnpm) by CI generating, installing, typechecking, building and migrating
each. Another combination is written the same way, but unproven.

## Drivers are named by the API they speak

A driver is named after the API it speaks, and an API after whoever defines it: `postgres`
(Postgres's protocol), `postgrest` (PostgREST's REST API), `s3` (Amazon S3's API, which most
stores speak), `supabase` (Supabase Realtime's protocol), `copypaste` (our realtime protocol,
`@copypaste/protocol`). A service that speaks an API a driver already speaks is not a driver but
a set of values for that driver's settings: Cloudflare R2 is `s3` with its account's endpoint,
region `auto` and path-style buckets ([File storage](../file-storage.md)). A new driver is
written only for a new API.

A provider can serve several axes at once, with one set of settings. A Supabase project is a
PostgREST API (`postgrest`, at its `/rest/v1`), a Realtime server (`supabase`) and an S3 store:
its URL and secret key feed the first two, unless their own settings name another
([Database](../database.md#drivers)).

## The realtime server is a separate program

The `copypaste` driver reaches a realtime server over its protocol, so the app never depends on
how the server is written: today's is the Node process in `apps/realtime-node`, and another speaking
the same protocol, in any language, is the same choice of driver. What a server must do is the
protocol (`@copypaste/protocol`) and the suite that checks it from outside,
`@copypaste/realtime-conformance`: its admission cases run against Supabase's policies too. A
server is shipped as a container image, which any host runs whatever it is written in; CI runs
the suite against the image `apps/realtime-node` builds.

## Operations follow from the runtime

| Runtime     | Cleanup                       | HTTPS and HSTS                      | Rate limit      | With the `postgres` driver            |
| ----------- | ----------------------------- | ----------------------------------- | --------------- | ------------------------------------- |
| Vercel      | Vercel Cron (`vercel.json`)   | Vercel                              | Vercel Firewall | Many processes: a pooler              |
| Node server | A scheduler calling the route | A proxy: Caddy, a Cloudflare Tunnel | The proxy       | Few processes, each with its own pool |

Our realtime server can't run on Vercel, whose functions hold no websocket: with the `copypaste`
driver it runs as a program of its own, beside the app or elsewhere.

## Topologies

How the parts are spread over machines is a choice apart from the axes.
[Vercel](../deploy/vercel.md) and [Node server](../deploy/node-server.md) run the app alone, beside
services others run (a Supabase project, a store). [Self-hosting](../deploy/self-hosting.md) puts
every part on one machine: a Node server, Postgres, SeaweedFS and our realtime server behind Caddy.
