# Development

This page is for a developer working on this repository. It says how to run the app locally,
what each command does, how the tests are run, and where each kind of code goes.
[Conventions](conventions.md) and [Interface](interface.md) hold the rules a change follows, and
[Releasing](releasing.md) says how a version is published.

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
| `pnpm screenshots`                           | Takes the app's screenshots again into `docs/images`, on the production build and the local Supabase stack                           |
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
| `pnpm changeset`                             | Note a change for the changelogs ([Releasing](releasing.md#note-a-change))                                                           |
| `pnpm release:version`                       | Move the published packages to the next version and write their changelogs ([Releasing](releasing.md#make-a-release))                |
| `pnpm release:pack`                          | Pack a release's tarballs and notes, as its workflow does (`tooling/release`)                                                        |

## What to run for a change

CI ([below](#ci)) runs each of these, or the check it stands for, on every push and pull request.
Run locally what your change touches:

| What you changed                                                                  | Run                                                                  |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Anything, before every commit                                                     | `pnpm check`: lint, FSD lint, knip, typecheck, formatting, the tests |
| Routing, `app/`, `next.config.ts`, caching, server rendering, a package's exports | `pnpm build`: some errors only show there                            |
| The generator's `templates/` or `src/generated/`                                  | `pnpm generate:host`, `pnpm build`, `pnpm test:combinations`         |
| `@lynstack/copypaste`'s subpaths or build                                         | `pnpm test:e2e:published` (on the supabase stack)                    |
| A migration                                                                       | `pnpm db:types` on a fresh supabase stack, and commit what it writes |
| A lock, a grant, a policy or a database driver: what PGlite can't show            | `pnpm test:db` (on the supabase stack)                               |
| Creating, saving, live sync, encryption, burn-after-read, files                   | `pnpm test:e2e` and `pnpm test:e2e:standalone`, each on its stack    |
| The base path, the rewrites, links or cookies' paths                              | `pnpm test:e2e:base-path` (on the supabase stack)                    |
| A storage driver                                                                  | `pnpm test:storage`, on a stack's settings (`pnpm stack:env`)        |
| The realtime protocol, its drivers or `apps/realtime-node`                        | `pnpm test` runs its conformance suite; CI runs it on the image too  |
| A host's `compose.yml` or a Dockerfile                                            | `pnpm docker:up`, as CI's Docker image job                           |

Every command a person or CI runs is a script in `package.json`. A command run more than once
becomes a script, listed in [Commands](#commands). Both local stacks migrate through
`pnpm db:migrate`, as a host does.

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

### Writing a test

Reviews here keep finding tests that pass with their behavior removed, so each test is
[proven by mutation](#mutation-testing).

- **What has one**: each API route (status codes, authorization, response shape), each rule in
  `entities`, each state of the autosave and upload queues, and each SQL function, constraint and
  privilege. A component test finds things by role and label, as a user would.
- **A rule with several inputs is one table** (`it.each`, or a `Record` keyed by the case) over the
  [design cases](design-cases.md) that apply. A case left out is named in the test, with why.
- **A test double calls the real rule** (`canDo`, `DENIED_CODE`, `REFUSALS`, `fitsBroadcast`). Where
  it must restate one, its comment names the function it mirrors, and a change to that function
  changes the double in the same commit, with a test that fails if they diverge.
- **A helper, fixture or double has one copy**: one that a second test file needs moves to the
  slice's `test/` or the package's. A case table several sides share is one module they all run.
  Search these before writing a test of a server rule by hand; one that a shared case covers is
  removed, once the case's runner asserts all it did:
  - how the server responds to each request: `@copypaste/protocol/cases`;
  - which channels a token admits, and which a clip or a free name has:
    `@copypaste/protocol/topic-cases`;
  - which uploads count toward the file limit: `@copypaste/core/live-file-cases`.
- **Every wait has a name**: the constant that sets the delay (`TRACK_RETRY_MS`), a helper
  (`pastTypingBroadcast`) or the event that ends it, never a bare number or a real sleep. A number
  outgrown by its delay turns "sent nothing" into a check of nothing. Assert an exact delay one step
  before it and at it. A retried write waits a jittered backoff: advance past its longest wait.
- **A test closes what it opens** that joins module or page state (an autosave's listeners, the
  leave guard, `clipInTab`). `TEST_DEFAULTS` (`tooling/vitest-config`) restores mocks, stubs and
  timers after every test, and each package's `test/setup.ts` the DOM; a suite's hooks don't repeat
  it (ESLint `no-restricted-syntax`).
- **Assertions are exact**: the count, the refusal's code, the constant's value. A helper that
  asserts is named `expect…` or `assert…` (ESLint `vitest/expect-expect`).
- **Data is the test's own** (`packages/server/src/test/clip-fixtures.ts`), not production limits,
  unless the limit is what it tests. Only the test of a deliberately slow cost (PBKDF2's iterations)
  pays it.
- **A file outside the package is read through `repoFile`** (`@copypaste/vitest-config`), which fails
  unless turbo.json's test tasks hash it; otherwise `pnpm check` passes from cache.
- **Coverage may not fall**: `pnpm test:coverage` fails under the thresholds in each package's
  `vitest.config.mts`, which `KEEP_UNDER_COVERAGE` raises as coverage rises; commit what it writes.
  A threshold is lowered only when code moves to another package and takes its covered lines along,
  and the commit says so. `packages/copypaste`, `tooling/e2e`, `tooling/realtime-conformance` and
  `tooling/tsconfig` measure none.

### Mutation testing

`pnpm test:mutation` runs Stryker on the source files it is given, or else on those a change
touches: what differs between where `HEAD` forked from `--base` (their merge base; default
`origin/main`) and the working tree, committed or not, and new files. On a branch made from
local `main`, pass `--base main`; for the last commit alone, `--base HEAD~1`. What `--base`
gained after the fork is left out. Each package's files run in that package, with its tests
(`tooling/mutation`). The word catalogs are not mutated: a mutant there changes a word, and
reruns every test of the package.

A run is incremental: each package keeps its results in `reports/stryker-incremental.json`, and
the next run tests again only the mutants whose code or tests changed; `--force` reruns them all.

Kill each surviving mutant with a test, or name it in the commit body as one that changes no
behavior. Break by hand what Stryker doesn't mutate (SQL, a test double or fixture, a word catalog, a
template, an end-to-end or integration test, a config): see the test fail, then restore the line. The
commit body says what was run in a line or two.

### End-to-end tests

Playwright runs each app's suite (`apps/host-next/e2e`, then the CLI's build in `packages/cli/e2e`)
on the production build against a local stack. Start the stack and install the browser once:

```sh
pnpm stack:up supabase
pnpm --filter host-next exec playwright install chromium
pnpm test:e2e
```

A spec imports `test` from `@copypaste/e2e/test`, which closes every browser context the test
opened itself (a second device) once it ends; ESLint refuses Playwright's own in a spec.

`pnpm test:e2e:standalone` runs them on the standalone stack instead (`pnpm stack:up standalone`
first), starting our realtime server itself.

Outside CI, Playwright reuses a server already listening on a suite's port (27130–27134 for the
reference host, 27140–27141 for the CLI, 27132 for our realtime server; [Ports](#ports)) instead
of starting its own. A build left running from an earlier run then answers in its place, on
whatever stack and base path that run used: a standalone run can test the supabase stack's build.
Stop it first (`lsof -nP -iTCP:27130-27141 -sTCP:LISTEN` shows what listens).

`pnpm test:e2e:published` runs the reference host's suite on what a host installs from npm: it packs
`@lynstack/copypaste` as `pnpm publish` would, has the generator write the reference host's
choices as a project of its own in a folder of the system's temporary directory, outside the
workspace, adds apps/host-next's own pages, installs it with npm on the tarball, and builds and
serves that (`tooling/e2e/src/published-host.mts`, `E2E_HOST=published`). The packed generator's
own CLI is what `pnpm test:combinations` runs.
It needs the network, for npm.

### CI

CI (`.github/workflows/ci.yml`) runs, on every push to `main`, every pull request and every
release ([Releasing](releasing.md#make-a-release)):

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
| 27195       | The Postgres `pnpm test:combinations` migrates generated hosts against |

## How the code is organized

A pnpm workspace run by Turborepo.

| Folder               | Holds                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/host-next`     | The Next.js app: a host the generator writes, with this repository's tests and pages beside its files                                            |
| `apps/realtime-node` | Our realtime server                                                                                                                              |
| `packages/*`         | The app itself, as packages (below)                                                                                                              |
| `tooling/*`          | Shared ESLint, TypeScript, Vitest and tsdown settings, the end-to-end steps, the realtime protocol's conformance suite, and what packs a release |
| `infra/docker`       | The local stacks and the self-hosting Compose file                                                                                               |

| Package                      | Holds                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `@copypaste/core`            | A clip's rules: limits, expiry, names, who may do what, each refusal          |
| `@copypaste/protocol`        | What both ends of the API and of live sync agree on                           |
| `@copypaste/crypto`          | The encryption format                                                         |
| `@copypaste/crdt`            | The clip's text as a Yjs document                                             |
| `@copypaste/db`              | The schema, its migrations and tests, and the database drivers                |
| `@copypaste/storage`         | The file store drivers                                                        |
| `@copypaste/server`          | The API's routes, as `(Request) => Response`                                  |
| `@copypaste/host`            | A host's side any framework shares: the proxy's decisions, config, app files  |
| `@copypaste/client`          | The API's client, its retry queue, and what live-sync transports implement    |
| `@copypaste/realtime`        | Each realtime server's driver: the browser's transport and the server's side  |
| `@copypaste/ui`              | Gốm's components by the app's names, and generic ones it lacks, with no words |
| `@copypaste/markdown-editor` | The Markdown editor's CodeMirror parts, with no framework, app or words       |
| `@copypaste/react`           | The screens, their words, and the browser's parts of the client               |
| `@copypaste/next`            | The Next.js shell: layout, error pages, metadata, proxy and the API's route   |
| `@copypaste/config`          | Where each setting comes from, read from the environment or the config file   |
| `@copypaste/logger`          | Structured JSON logs                                                          |
| `@lynstack/copypaste-cli`    | The CLI                                                                       |
| `@lynstack/create-copypaste` | The generator: a host's files from what it is made of                         |
| `@lynstack/copypaste`        | The published package: every subpath a host imports, from the packages above  |

Each package has a README. Packages export by subpath (`@copypaste/core/slug`), never from one
root. A package's code takes its settings through `@copypaste/config`, and reads the environment
only in the files its `eslint.config.mjs` names as `environmentReaders`, such as a process's
entry point ([Conventions](conventions.md#files-and-packages)).

### Which package may depend on which

A package depends at run time (its `dependencies`) only on packages of a lower layer, never on
one of its own: a driver never depends on the API it serves, nor a rule on what composes it.
`tooling/vitest-config/package-layers.test.ts` reads this table and every package's manifest, and
fails on a dependency that points up, or a package the table doesn't place.

| Layer | Packages                                                                              |
| ----- | ------------------------------------------------------------------------------------- |
| 0     | `@copypaste/core`, `@copypaste/logger`, `@copypaste/ui`, `@copypaste/markdown-editor` |
| 1     | `@copypaste/crypto`, `@copypaste/crdt`, `@copypaste/db`, `@copypaste/storage`         |
| 2     | `@copypaste/protocol`                                                                 |
| 3     | `@copypaste/client`                                                                   |
| 4     | `@copypaste/server`, `@copypaste/realtime`, `@copypaste/react`                        |
| 5     | `@copypaste/config`                                                                   |
| 6     | `@copypaste/host`                                                                     |
| 7     | `@copypaste/next`                                                                     |
| 8     | `@lynstack/copypaste`, `@lynstack/copypaste-cli`, `@lynstack/create-copypaste`        |

A rule two layers share goes in the lower one, as the host's proxy and the pages pick a language
by `pickLocale` in `@copypaste/core`. The published packages bundle the others, which they list as
`devDependencies`.

`apps/host-next` is written by the generator: change a host file in
`packages/create-copypaste` and run `pnpm generate:host`, never the file in `apps/host-next`
([The generated host](#the-generated-host)).

The `@copypaste/*` packages are private. A host installs `@lynstack/copypaste`, which holds no
code of its own: each file in its `src/` re-exports one of their subpaths under the same path. In
the workspace its `exports` point at `src/`, so `apps/host-next` runs on the sources with no
build. `apps/host-next` imports that package alone, except in its tests, which reach the private
packages' test helpers. [Releasing](releasing.md) says how the package is built and published.

`@copypaste/react` follows [Feature-Sliced Design](https://fsd.how) v2.1: a layer imports only
from layers below it, and other slices only through their `index.ts`. ESLint and
[Steiger](https://github.com/feature-sliced/steiger) enforce it. It imports its own
layers by `#/` (package.json "imports") where the app says `@/`.

### Where code goes

The app's shell is spread over one app and three packages:

| Folder               | Holds                                                                             |
| -------------------- | --------------------------------------------------------------------------------- |
| `apps/host-next/app` | Next.js routing only                                                              |
| `apps/host-next`     | Beside `app/`: the settings, the server's wiring, fonts and styles, test fixtures |
| `packages/host/src`  | A host's side any framework carries out: the proxy, routes, logs, tracing         |
| `packages/next/src`  | Next.js's side of the shell: routes, proxy, hooks, layout, error pages            |
| `packages/react/src` | The screens, in Feature-Sliced Design's layers                                    |

**`apps/host-next`** has no layers: its code sits at its root by job.

- `app/`: the app's routes are in `app/copypaste-app` (`APP_ROUTES`), the host's own in
  `(host)`. Each file re-exports from `@lynstack/copypaste`, on the config `server/` builds.
- `copypaste.config.ts`: every setting of the app and the environment variable it comes from
  (`@copypaste/config`). `next.config.ts` and the global error page load it too.
- `server/`: server only (`import "server-only"`). It holds the drivers the settings choose
  (`drivers.ts`) and the `log`. Tracing is started from `instrumentation.ts`.
- `server/configured-*.ts`: the API's config, the proxy's shell and the site's config (pages,
  version). Only the API's is built on the drivers: they are apart so the pages and the proxy
  load none.
- `ui/`: fonts, `globals.css`, the live-sync transports the host installs
  (`realtime-clients.tsx`) and its analytics. `globals.css` takes
  `@lynstack/copypaste/styles.css`, which is `@copypaste/next`'s styles on `@copypaste/ui`'s
  tokens.
- `test/`: shared test setup and fixtures.

**`packages/host`**

- `src/proxy/`: what happens before every request, for any framework to carry out: the request
  ID, the `SITE_PASSWORD` lock, the headers.
- `src/api/`: the routes beside the API: the deployment's version and live sync's settings.
- `src/app-files/`: the web app manifest, the download and share workers, and the icons.
- `src/log/`: each event the app's server logs, and the request's ID.
- `src/instrumentation/`: the exporter that strips a clip from spans; `src/tracing/` registers
  OpenTelemetry's SDK on the settings, through it.
- `src/privacy/`: a page's address with no clip name or key, for a tracker the host adds.
- `src/release/`: the release this code is at, from the published package's version.
- `src/config.ts`: the configs a host gives the app.

**`packages/next`**

- `src/routes/`: each route's Next.js glue: metadata, and `notFound()` for paths no page has.
- `src/api/`: the API as a Next.js Route Handler.
- `src/app-files/`: the route the app's files are served by, and the rewrites that send them
  to it.
- `src/analytics/`: what a tracker the host adds may report of the page shown.
- `src/proxy/`: carries out the host package's decisions as Next.js runs a proxy (the root
  `proxy.ts`).
- `src/instrumentation/`: Next.js's server hooks (the root `instrumentation.ts`). It logs errors
  no Route Handler caught.
- `src/layout/`: the root layout, metadata, and Next.js's router and link for the pages.
- `src/error/`: the error pages (`app/copypaste-app/[lang]/error.tsx`, `app/global-error.tsx`),
  made from the React package's, on Next.js's link.

**`packages/react`** ([its README](../packages/react/README.md) lists what it exports)

- `src/app/`: the shell around every page, tied to no framework. `layout` holds the header,
  footer, new-version notice, share worker's registration and global error page. `theme` holds the light or dark theme and
  its switch.
- `src/pages/<page>/`: one slice per screen (`home`, `clip`, `not-found`, `error`). Each has
  `ui/`, `model/` (hooks, state) and `lib/`, grouped by job in folders once large, and `test/`
  for the doubles its tests share.
- `src/entities/clip/`: the clip itself. Its rules come from `@copypaste/core` (who may do what,
  expiry, name, text size), with its file limits and UI.
- `src/shared/`: what every layer uses, one segment per job (below).
- `src/shared/editor`: the text editor on `@copypaste/markdown-editor` (its React component, live
  sync of its text, other devices' carets), apart so other pages don't load it.
- `src/shared/crdt`: the clip text as a Yjs doc (seeding, stored state), apart for the same
  reason.

The clip's rules belong to `entities/clip`. A `shared` segment holds a rule only where its own
mechanism carries the rule out:

| Segment           | Holds                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------- |
| `api`             | The API's client. It asks the limits again after a refusal over one                   |
| `auth`            | The owner token this browser holds                                                    |
| `crypto`          | The cipher, and the keys this browser keeps                                           |
| `config`          | The client's config and the site's                                                    |
| `direct-transfer` | Client only: a file sent straight to another device on the clip, over WebRTC          |
| `download`        | Saving a file as the browser's own download, through the download worker              |
| `i18n`            | Words and languages                                                                   |
| `lib`             | Helpers by kind: async, browser, format, HTTP, storage, text                          |
| `navigation`      | The host's router and link                                                            |
| `share-target`    | What other apps share: the share worker, and the shares waiting in this browser       |
| `telemetry`       | Error reports, and URLs for a tracker                                                 |
| `ui`              | Components the pages share, such as the copy button and notices                       |
| `realtime`        | Client only: the live-sync channel. It keeps the device limit and checks owner proofs |

### The generated host

[Hosts](architecture/hosts.md#a-host-is-generated) says why a host is generated. These are the
rules for changing the generator. Paths below are from `packages/create-copypaste` unless they
start at the repository's root.

- **A host is written from here, and `apps/host-next` is one.**
  `packages/create-copypaste/templates/` holds the files that are the same for every host that
  takes them (`framework/<name>`, and a folder per choice that adds files), as real TypeScript
  with no placeholders; `src/generated/` writes the files that differ by what is chosen
  (package.json, the installed drivers, `vercel.json`, the Dockerfile, Compose, `.env.example`,
  the README). A path comes from one folder only; the generator refuses two.
- **The reference host is `REFERENCE_HOST`** (`src/reference-host.ts`): every driver, in this
  workspace, with the scripts and tools its tests need. After a change to `templates/`,
  `src/generated/` or `REFERENCE_HOST`, run `pnpm generate:host`, which writes `apps/host-next`
  again, and commit what it writes. `apps/host-next/test/generated-host.test.ts` fails on a host
  file that differs from what the generator writes, and on one neither generated nor the host's
  own (its tests and their tools, the pages in `app/(host)`, its guides): fix the template or the
  code that writes it, never the host's copy or the test. So the templates are linted, typechecked
  and tested in `apps/host-next`.
- **The versions a host installs** live in `src/host-packages.ts`, the workspace catalog's where
  it holds one (`host-packages.test.ts` compares them): update them there.
- **Each combination the generator is known to write well is an entry of `COMBINATIONS`**
  (`src/combinations.ts`), with how far it is proven: `e2e` (the end-to-end suites run on it) or
  `build` (`pnpm test:combinations` generates it with the packed CLI, as a person would, then
  installs, typechecks, builds and migrates it and checks its Compose files). A change to what a
  host is made of runs `pnpm test:combinations`, and `pnpm test:e2e:published` when the reference
  host's choices are touched (`tooling/e2e`).
- **A host keeps nothing of the generator's**: once written, its files are its owner's, and
  nothing writes them again. A change here never assumes an existing host follows it; an upgrade
  raises `@lynstack/copypaste` alone.
- **Every `.env.example`** is written from `@copypaste/config/variables`: a new variable goes
  there ([Settings](conventions.md#settings)), never into a template.

## Debugging

A bug is reproduced before it is fixed, at the lowest layer that shows it: each layer down is
faster and more deterministic, and the reproduction becomes the bug's test.

| The bug shows in…                                                           | Reproduce it with                                                                                                                                           |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A server rule: who may do what, what a write does, a refusal                | The shared case tables of `@copypaste/protocol/cases` (`packages/protocol/cases/index.ts` lists them), which the route and SQL tests run                    |
| A SQL function or constraint                                                | A PGlite test in `packages/db/tests`, its clock pinned by `freezeDbClock`; a lock across transactions, a grant or RLS: `pnpm test:db` on the supabase stack |
| A client against the API: a lost response, a peer's change before a request | `setupTestSite` (`@copypaste/server/test-site`), which serves the real routes on PGlite                                                                     |
| The clip page: two pages of one tab, a request in flight, a lost response   | The page's doubles ([The clip page](architecture/clip-page.md#tests)): `world`, `openTab()`, `holdAt`, `world.loseNextAnswer`, `advance`                    |
| The network, the build, two real browsers                                   | An [end-to-end spec](#end-to-end-tests) on a stack, which runs the production build                                                                         |
| What only a browser itself does, such as putting a tab to sleep             | A real browser driven by Playwright ([A sleeping tab](#a-sleeping-tab))                                                                                     |

- **A test that fails now and then**: run it again with the seed its failure printed,
  `--sequence.seed=<seed>`. It is a bug in the test or the code; find which before running again.
- **CI fails and your machine doesn't**: read the failed job's log (`gh run view <id> --log-failed`),
  then compare the Node version (`nvm use`), the stack, the lockfile, a build still listening from an
  earlier run ([End-to-end tests](#end-to-end-tests)), and a cached result: `pnpm test --force` or
  `pnpm test:coverage --force` runs past the cache (`pnpm check` hands its flags to Prettier).
- **An edit doesn't show on another device**: follow it hop by hop, through the typing, the save and
  its response, the announcement, the channel and the receiving page. What looks like live sync can
  be a save that never left.
- **Only a real browser shows it**: find the order of events it produces, then replay that order on a
  fake, as `packages/realtime/src/supabase/client-wake.test.ts` replays Edge's late `close`.
- **What the server did**: `LOG_LEVEL=debug` and `LOG_FORMAT=pretty` ([Logs](operations.md#logs)).
  A log line never carries a clip name or content, while debugging too: look at those in a test or
  a debugger.
- **When it broke**: `git bisect run` with the failing test as the command.
- **A page across a tab's resume**: on `pnpm build` and `pnpm start`, not `pnpm dev`, whose Fast
  Refresh reloads the page when the tab resumes.

### A sleeping tab

Edge puts a background tab to sleep (after 15 minutes by default), freezing it, and closes its
websocket as it wakes ([Live sync](architecture/live-sync.md#rates)). Chromium has no such feature,
so this reproduces only in Edge:

1. Launch Edge through Playwright, headed, with a debugging port:
   `chromium.launch({ executablePath: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", headless: false, args: ["--remote-debugging-port=<port>"] })`.
2. Open the clip in a tab made through the DevTools protocol (`Target.createTarget`): a page
   Playwright makes itself always reports visible, and never sleeps.
3. From an `edge://settings/system` tab, shorten the wait to its minimum, 30 seconds:
   `chrome.settingsPrivate.setPref("edge.sleeping_tabs.threshold", 30, "", callback)`.
4. Make and activate another tab to hide the clip's. Check that the clip's page reports `hidden`
   before waiting, and log its `freeze` and `resume` events to confirm it slept.

## Known issues

- `pnpm dev` shows a runtime error on every 404 under `app/copypaste-app/[lang]/[...rest]`
  ("cannot have a negative time stamp"). It comes from React's performance tracks, which only
  development runs. It is a Next.js bug
  ([vercel/next.js#86060](https://github.com/vercel/next.js/issues/86060)), absent from a
  production build.
