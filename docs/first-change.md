# A first change

This page is for a developer about to make a first change here. It says what to read and in
which order, follows one save through the code so that each package has a place, and says where
each common kind of change starts. [Development](development.md) has the setup and every
command, and [CONTRIBUTING.md](../CONTRIBUTING.md) says how a change is submitted.

## What to read, in order

1. [Overview](architecture/overview.md): the parts, the [terms](architecture/overview.md#terms)
   and the [principles](architecture/overview.md#principles). Every other page and the code's
   comments use those terms without explaining them.
2. [Conventions](conventions.md): how code is written here. A tool enforces most of it, and
   names the rule when it refuses a change.
3. The page of what you change, from [Where a change starts](#where-a-change-starts). The other
   pages can wait until a change takes you to them.

Then run the app ([First run](development.md#first-run)), open one clip in two windows, and
type in one of them. The next section follows what that does.

## One save, end to end

Typing in a clip saves it. That one write passes through most of the packages, in this order:

| Where                                         | What happens there                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `packages/react/src/pages/clip/model/text`    | `autosave.ts` waits for a pause in the typing; `text-saver.ts` or `text-appender.ts` seals the text and sends it |
| `packages/client/src/api/clip-api.ts`         | `saveText` or `append` sends the request, the clip's name in a header, and checks the response                   |
| `packages/protocol/src/api/clip-requests.ts`  | `SaveClipRequest`: the schema of the request's body, which the page and the server both import                   |
| `packages/next/src/api/next-api.ts`           | Next.js hands the request to the API's handler                                                                   |
| `packages/server/src/api-route-template.ts`   | `ROUTE_TABLE` names the route of each path and method: `saveClip`                                                |
| `packages/server/src/clip-save.ts`            | `saveClip` parses the request, checks who may make the change, and creates the clip, updates it or appends to it |
| `packages/db/src/clip-writes.ts`              | `createClip` and `updateClipWithinBudget` call the SQL functions `create_clip` and `update_clip_at_version`      |
| `packages/db/migrations`                      | The SQL functions, which lock the clip's row and write it; `packages/db/schema.sql` holds each as it is today    |
| `packages/server/src/announce.ts`             | `announce` tells the clip's other devices, over live sync, as the write commits                                  |
| `packages/react/src/pages/clip/model/session` | The other window's page hears it on its channel (`use-clip-channel.ts`) and shows the text                       |

[Saving](architecture/saving.md) and [Concurrency](architecture/concurrency.md) say why each
step does what it does. Every other write of a clip takes the same path, through a route and a
SQL function of its own ([API routes](architecture/api.md)).

The tests follow the same path in three parts. The page's tests run whole editors against a
fake server, the routes' tests run each route on doubles of the database, and the SQL functions'
tests run on Postgres in WebAssembly. Shared cases keep the three to the same rules
([The clip page](architecture/clip-page.md#tests)).

## Where a change starts

| A change to                             | Starts in                                                               | Read first                                                 |
| --------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| A word on a screen                      | `packages/react/src/shared/i18n/messages`, in both languages            | [Interface](interface.md#words)                            |
| A screen, or a component                | `packages/react/src/pages`, or `packages/ui` for a generic component    | [Interface](interface.md)                                  |
| How the clip page loads, saves or syncs | `packages/react/src/pages/clip`                                         | [The clip page](architecture/clip-page.md)                 |
| A limit, or how a clip expires          | `packages/core/src/limits`, `packages/core/src/clip/expiry.ts`          | [Configuration](configuration.md#limits)                   |
| A refusal: its status or its words      | `REFUSALS` in `packages/core/src/clip/refusal.ts`                       | [Concurrency](architecture/concurrency.md#refusals)        |
| A route of the API                      | `packages/server/src`, its body's schema in `packages/protocol/src/api` | [API routes](architecture/api.md)                          |
| The schema, or a SQL function           | A new migration in `packages/db/migrations`                             | [Working on the schema](database.md#working-on-the-schema) |
| How a clip is encrypted                 | `packages/crypto/src`                                                   | [Encryption](architecture/encryption.md)                   |
| A setting a host reads                  | `packages/config/src/variables`                                         | [Settings](conventions.md#settings)                        |
| A file of the host                      | `packages/create-copypaste`, never `apps/host-next`                     | [The generated host](development.md#the-generated-host)    |
| The CLI                                 | `packages/cli/src`                                                      | [Its README](../packages/cli/README.md)                    |

Words, screens and the CLI are the easiest places to start. Some areas need the maintainer's
agreement before any code; [CONTRIBUTING.md](../CONTRIBUTING.md#before-you-start) lists them.

## When a check refuses the change

`pnpm check` refuses a first change most often for one of these. Each is a rule to follow, never
one to switch off:

- **A word is missing in one language.** The catalogs fail to compile until both have it.
- **A file passed 300 lines, or its name isn't kebab-case.** Split the file by job, or rename it
  ([Files and packages](conventions.md#files-and-packages)).
- **An import crosses a layer or reaches into another slice.** Move the code to the lowest layer
  every user of it can reach.
- **An export, a file or a dependency is unused.** Remove it.
- **The docs state a number the code no longer has.** Change the docs in the same change
  ([Tests](development.md#tests)).
- **Coverage fell under a package's threshold.** Add the test the new behavior lacks, and prove
  it ([Mutation testing](development.md#mutation-testing)).

[What to run for a change](development.md#what-to-run-for-a-change) lists what to run beyond
`pnpm check` for what you changed.
