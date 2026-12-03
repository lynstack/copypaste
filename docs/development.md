# Development

## Requirements

- Node 26. Run `nvm use` in the repository: under another version, import sorting differs from
  CI.
- pnpm, at the version in `package.json`'s `packageManager` (Corepack picks it up).
- Docker, for the local stacks.

## First run

```sh
pnpm install
pnpm stack:up supabase
pnpm stack:env supabase > apps/host-next/.env.local
pnpm dev                                        # http://localhost:27100
```

There are two local stacks, both in Docker (`infra/docker`), each started with its migrations
applied:

| Stack        | Runs                                                                                               | Live sync                            |
| ------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `supabase`   | Supabase's own services: Postgres, Auth, PostgREST, Realtime, Storage, pg-meta and its API gateway | Supabase Realtime                    |
| `standalone` | Plain Postgres and SeaweedFS (an S3 store)                                                         | Our realtime server, `pnpm realtime` |

`pnpm stack:env <stack>` prints the app's settings for a stack, and `pnpm stack:env standalone
--realtime` our realtime server's, for `apps/realtime-node/.env`. `pnpm stack:down <stack>` stops
it; add `--volumes` to delete its data.

`pnpm dev` shows a runtime error on every 404 under `app/copypaste-app/[lang]/[...rest]` ("cannot
have a negative time stamp"), from React's performance tracks, which only development runs: a
Next.js bug ([vercel/next.js#86060](https://github.com/vercel/next.js/issues/86060)), absent from
a production build.

## Commands

| Command                                      | What it does                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                   | The app on http://localhost:27100                                                                                                    |
| `pnpm realtime`                              | Our realtime server, on port 27101                                                                                                   |
| `pnpm cli <args>`                            | The CLI from source                                                                                                                  |
| `pnpm generate:host`                         | Writes `apps/host-next` again from the generator's templates and `REFERENCE_HOST`                                                    |
| `pnpm check`                                 | Lint, architecture lint, unused code, typecheck, formatting, tests with coverage                                                     |
| `pnpm test`                                  | Unit and component tests                                                                                                             |
| `pnpm test:watch`                            | The same again for each package whose files change, and those depending on it                                                        |
| `pnpm test:coverage`                         | Tests with coverage; fails under the thresholds                                                                                      |
| `pnpm test:mutation`                         | Mutation testing (Stryker) on the files given, or else those a change since `--base` touches ([Mutation testing](#mutation-testing)) |
| `pnpm test:db`                               | Database tests against the local Supabase stack                                                                                      |
| `pnpm test:e2e`                              | End-to-end tests on the production build and the local Supabase stack                                                                |
| `pnpm test:e2e:standalone`                   | The same on the standalone stack                                                                                                     |
| `pnpm test:e2e:base-path`                    | The same with the app mounted under `/paste`                                                                                         |
| `pnpm test:e2e:published`                    | The reference host's suite on the host the generator writes outside the workspace, on the packed package                             |
| `pnpm test:combinations`                     | Each combination the generator lists as proven by its build: generated, installed, typechecked, built, migrated                      |
| `pnpm test:storage`                          | Checks the configured file store ([File storage](file-storage.md))                                                                   |
| `pnpm test:realtime-conformance`             | The realtime protocol's suite against a running server ([Hosts](architecture/hosts.md))                                              |
| `pnpm build` / `pnpm start`                  | Production build, and serving it                                                                                                     |
| `pnpm lint` / `pnpm lint:fsd` / `pnpm knip`  | ESLint / Feature-Sliced Design lint / unused files, exports and dependencies                                                         |
| `pnpm typecheck`                             | TypeScript                                                                                                                           |
| `pnpm format` / `pnpm format:check`          | Prettier                                                                                                                             |
| `pnpm stack:up` / `stack:down` / `stack:env` | The local stacks                                                                                                                     |
| `pnpm db:migrate`                            | Apply migrations to `DATABASE_URL`'s database ([Database](database.md))                                                              |
| `pnpm db:types`                              | Regenerate the database types and `packages/db/schema.sql` from the local Supabase stack                                             |
| `pnpm docker:up`                             | Build and run the reference host's image and its cleanup (`apps/host-next/compose.yml`), on `apps/host-next/.env`                    |
| `pnpm selfhost:init` / `up` / `down`         | The self-hosted stack ([Self-hosting](deploy/self-hosting.md))                                                                       |

## Tests

- Tests sit next to the code as `*.test.ts(x)`, run by Vitest. Pure logic runs in Node; component
  tests opt into a DOM with `// @vitest-environment jsdom` and use Testing Library.
- Tests run in a new random order each time. A failing run prints its seed; repeat it with
  `--sequence.seed=<seed>`.
- The SQL functions, constraints and privileges are tested on PGlite (Postgres in WebAssembly)
  in `pnpm test`. Row locks across transactions, grants, RLS and Realtime are tested by
  `pnpm test:db` against the real stack.
- A client's tests run against the real API on PGlite: `setupTestSite`
  (`@copypaste/server/test-site`) sets the global `fetch` to serve the API's routes, a file store
  in memory and live sync whose announcements a test hears. Only the network is staged: a request
  offline, one whose response is lost after it committed, another device's change just before a
  request, or a refusal too costly to reach for real. The CLI's tests use it
  (`packages/cli/src/test/cli-site.ts`).
- A few tests read these docs and check the numbers they state against the code (`doc` in
  `@copypaste/vitest-config`). Change a limit, and the docs must change with it.

### Mutation testing

`pnpm test:mutation` runs Stryker on the source files it is given, or else on those a change
touches: what differs between where `HEAD` forked from `--base` (their merge base; default
`origin/main`) and the working tree, committed or not, and new files. On a branch made from
local `main`, pass `--base main`; for the last commit alone, `--base HEAD~1`. What `--base`
gained after the fork is left out. Each package's files run in that package, with its tests
(`tooling/mutation`).

### End-to-end tests

Playwright runs each app's suite (`apps/host-next/e2e`, then the CLI's build in `packages/cli/e2e`)
on the production build against a local stack. Start the stack and install the browser once:

```sh
pnpm stack:up supabase
pnpm --filter host-next exec playwright install chromium
pnpm test:e2e
```

`pnpm test:e2e:standalone` runs them on the standalone stack instead (`pnpm stack:up standalone`
first), starting our realtime server itself.

`pnpm test:e2e:published` runs the reference host's suite on what a host installs from npm: it packs
`@lynstack/copypaste` as `pnpm publish` would, has the generator write the reference host's
choices as a project of its own in a folder of the system's temporary directory, outside the
workspace, adds apps/host-next's own pages, installs it with npm on the tarball, and builds and
serves that (`tooling/e2e/src/published-host.mts`, `E2E_HOST=published`). The packed generator's
own CLI is what `pnpm test:combinations` runs.
It needs the network, for npm.

### CI

CI (`.github/workflows/ci.yml`) runs, on every push to `main` and every pull request:

- `pnpm check` and `pnpm build`;
- `pnpm test:combinations`, each combination the generator lists as proven by its build;
- on each stack, `pnpm test:storage` and the end-to-end tests; on the supabase stack, also
  `pnpm db:types` (failing when the database types or `packages/db/schema.sql` differ from what
  the migrations make), `pnpm test:db`, the end-to-end tests under a base path
  (`pnpm test:e2e:base-path`) and on the published package (`pnpm test:e2e:published`);
- the realtime server's image against the protocol's conformance suite
  (`.github/actions/realtime-image`);
- the Docker image: built, started with placeholder settings, serving pages, static files, the
  API, and scheduling the cleanup.

[AGENTS.md's Commands](../AGENTS.md#commands) says which of these to run locally for a change.

The realtime server ships as a container image, `ghcr.io/lynstack/copypaste-realtime-node`, tagged
with the version of `@lynstack/copypaste` it goes with. **Publish the realtime image**
(`.github/workflows/publish-realtime-image.yml`), run by hand on `main` with that version,
builds the image, runs the suite against it and pushes that same image, refusing a version
already published.

### Ports

Everything listens in one block, 27100–27199: below 32768, so never in Linux's range for
ephemeral ports, and clear of the ports common dev tools take (3000, 5432, 5000 and 7000 on macOS,
the Supabase CLI's 5432x). Inside a container each service keeps its own.

| Port        | What listens                                                           |
| ----------- | ---------------------------------------------------------------------- |
| 27100       | The app: `pnpm dev`, `pnpm start` and its Docker image                 |
| 27101       | Our realtime server: `pnpm realtime` and its Docker image              |
| 27110–27113 | The `supabase` stack: its API gateway, Postgres, pg-meta and PostgREST |
| 27120–27121 | The `standalone` stack: Postgres and S3 (SeaweedFS)                    |
| 27130–27134 | The reference host's end-to-end servers                                |
| 27140–27141 | The CLI's end-to-end servers                                           |

## How the code is organized

A pnpm workspace run by Turborepo.

| Folder               | Holds                                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `apps/host-next`     | The Next.js app: a host the generator writes, with this repository's tests and pages beside its files                      |
| `apps/realtime-node` | Our realtime server                                                                                                        |
| `packages/*`         | The app itself, as packages (below)                                                                                        |
| `tooling/*`          | Shared ESLint, TypeScript, Vitest and tsdown settings, the end-to-end steps, and the realtime protocol's conformance suite |
| `infra/docker`       | The local stacks and the self-hosting Compose file                                                                         |

| Package                      | Holds                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `@copypaste/core`            | A clip's rules: limits, expiry, names, who may do what, each refusal         |
| `@copypaste/protocol`        | What both ends of the API and of live sync agree on                          |
| `@copypaste/crypto`          | The encryption format                                                        |
| `@copypaste/crdt`            | The clip's text as a Yjs document                                            |
| `@copypaste/db`              | The schema, its migrations and tests, and the database drivers               |
| `@copypaste/storage`         | The file store drivers                                                       |
| `@copypaste/server`          | The API's routes, as `(Request) => Response`                                 |
| `@copypaste/host`            | A host's side any framework shares: the proxy's decisions, config, app files |
| `@copypaste/client`          | The API's client, its retry queue, and what live-sync transports implement   |
| `@copypaste/realtime`        | Each realtime server's driver: the browser's transport and the server's side |
| `@copypaste/ui`              | Generic components and design tokens, with no business logic or words        |
| `@copypaste/react`           | The screens, their words, and the browser's parts of the client              |
| `@copypaste/next`            | The Next.js shell: layout, error pages, metadata, proxy and the API's route  |
| `@copypaste/config`          | Where each setting comes from; the only package that reads the environment   |
| `@copypaste/logger`          | Structured JSON logs                                                         |
| `@lynstack/copypaste-cli`    | The CLI                                                                      |
| `@lynstack/create-copypaste` | The generator: a host's files from what it is made of                        |
| `@lynstack/copypaste`        | The published package: every subpath a host imports, from the packages above |

`apps/host-next` is what `@lynstack/create-copypaste` writes from its `REFERENCE_HOST`
(`src/reference-host.ts`), which installs every driver so the host runs on either local stack, and
the scripts and tools of its tests: change a host file in the
generator's `templates/` (or the code that writes it, `src/generated/`) and run
`pnpm generate:host`, never the file in `apps/host-next`. Its `test/generated-host.test.ts` fails
on a file that differs from what the generator writes, and on one neither generated nor listed as
the host's own (its tests and their tools, the pages in `app/(host)`). The versions a host
installs are the generator's (`src/host-packages.ts`), the catalog's where it holds them; update
them there. Its `.env.example`, like every host's, is written from the registry of variables in
`@copypaste/config/variables`, each with its comment and the drivers that read it: a host lists
only those it reads, and its Dockerfile's build arguments are those of them read at build.

Each package has a README. Packages export by subpath (`@copypaste/core/slug`), never from one
root.

The `@copypaste/*` packages are private. A host installs `@lynstack/copypaste`, which holds no code:
each file in its `src/` re-exports one of their subpaths under the same path, and
`pnpm --filter @lynstack/copypaste build` (tsdown) builds them all into its `dist/`, each module at
its own path so its `"use client"` stays, with the React Compiler run on the modules marked
`"use client"` alone (the others may render as server components, which it would break). In
the workspace its `exports` point at `src/`, so `apps/host-next` runs on the sources with no build;
`publishConfig.exports`, which tsdown writes beside them, point at `dist/`: publish it with
`pnpm publish`, which reads them, never `npm publish`, which ships the `src/` ones. `pnpm` packs
every package with no `devDependencies` (`beforePacking` in `.pnpmfile.cjs`): no one who installs
it needs them, and they name the private packages, which npm doesn't hold. A release adds
each migration it holds to `RELEASED_MIGRATIONS` (packages/db/AGENTS.md) before it is published:
publishing runs `pnpm --filter @copypaste/db check:release` first (`prepublishOnly`), which fails,
naming each migration not listed and its hash, or one changed since its release, until it does. Its
dependencies are the private packages' npm dependencies and peers, but for `BUILT_IN_NPM`
(`@copypaste/tsdown-config`), the packages the workspace patches and their importer, which both
published packages build in with their licenses, since a patch applies only in this workspace.
tsdown fails on any other it would build in, and `apps/host-next/test/published-package.test.ts` on
any other difference. `apps/host-next` imports it alone, but in its tests, which reach the private
packages' test helpers.

`@copypaste/react` follows [Feature-Sliced Design](https://fsd.how) v2.1: a layer imports only
from layers below it, and other slices only through their `index.ts`. ESLint and
[Steiger](https://github.com/feature-sliced/steiger) enforce it. It imports its own
layers by `#/` (package.json "imports") where the app says `@/`.

Where each kind of code goes in the app and the packages of its shell. Rows marked `host:`,
`next:` and `react:` are inside `packages/host`, `packages/next` and `packages/react`; the rest
inside `apps/host-next`, which has no layers: its code sits at its root by job.

| Path                         | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`                       | Next.js routing only, the app's in `app/copypaste-app` (`APP_ROUTES`), the host's own in `(host)`. Each file re-exports from `@lynstack/copypaste`, on `server/`'s config                                                                                                                                                                                                                                                                                                                                   |
| `copypaste.config.ts`        | Every setting of the app and the environment variable it comes from (`@copypaste/config`); `next.config.ts` and the global error page load it too                                                                                                                                                                                                                                                                                                                                                           |
| `server/`                    | Server only (`import "server-only"`): the drivers the settings choose (`drivers.ts`) and the `log`; tracing is started from `instrumentation.ts`                                                                                                                                                                                                                                                                                                                                                            |
| `server/configured-*.ts`     | The API's config, the proxy's shell and the site's (pages, version) on those, apart so the pages load no driver                                                                                                                                                                                                                                                                                                                                                                                             |
| next: `src/routes/`          | Each route's Next.js glue: metadata, and `notFound()` for paths no page has                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| host: `src/proxy/`           | What happens before every request, for any framework to carry out: request ID, `SITE_PASSWORD` lock, headers                                                                                                                                                                                                                                                                                                                                                                                                |
| next: `src/proxy/`           | Carries that out as Next.js runs a proxy (root `proxy.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| next: `src/instrumentation/` | Next.js server hooks (root `instrumentation.ts`): logs errors no Route Handler caught                                                                                                                                                                                                                                                                                                                                                                                                                       |
| next: `src/layout/`          | Root layout, metadata, Next.js's router and link for the pages                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `ui/`                        | Fonts, `globals.css` (which takes `@lynstack/copypaste/styles.css`: `@copypaste/next`'s styles, on `@copypaste/ui`'s tokens), the live-sync transports it installs (`realtime-clients.tsx`) and its analytics                                                                                                                                                                                                                                                                                               |
| next: `src/error/`           | The error pages (`app/copypaste-app/[lang]/error.tsx`, `app/global-error.tsx`), from react's, on Next.js's link                                                                                                                                                                                                                                                                                                                                                                                             |
| react: `src/app/`            | The shell around every page, with no framework's: `layout` (header, footer, new-version notice, the global error page), `theme` (the light or dark theme and its switch)                                                                                                                                                                                                                                                                                                                                    |
| react: `src/pages/<page>/`   | One slice per screen (`home`, `clip`, `not-found`, `error`): `ui/`, `model/` (hooks, state), `lib/`, each grouped by job in folders once large; `test/`: doubles its tests share                                                                                                                                                                                                                                                                                                                            |
| react: `src/entities/clip/`  | The clip itself: its rules from `@copypaste/core` (who may do what, expiry, name, text size), file limits, UI                                                                                                                                                                                                                                                                                                                                                                                               |
| react: `src/shared/`         | What every layer uses. The clip's rules are `entities/clip`'s, but for those a segment's own mechanism carries out: `api` (the API's client; asks the limits again after a refusal over one), `auth`, `crypto` (the cipher, the keys this browser keeps), `config`, `i18n` (words, languages), `lib`, `navigation` (the host's router and link), `telemetry` (error reports, URLs for a tracker), `ui`, and the client-only `realtime` (the live-sync channel; keeps the device limit, checks owner proofs) |
| react: `src/shared/editor`   | The text editor (CodeMirror, Markdown formatting), apart so other pages don't load it                                                                                                                                                                                                                                                                                                                                                                                                                       |
| react: `src/shared/crdt`     | The clip text as a Yjs doc (seeding, stored state), apart for the same reason                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `test/`                      | Shared test setup and fixtures                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

The rules the code follows (architecture, style, tests, review) are in
[AGENTS.md](../AGENTS.md). Read it before a change.
