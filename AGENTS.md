# CopyPaste — Agent Instructions

A temporary online clipboard: paste text or files at `/clip#<any-name>`, open the link on another
device. Clips sync live, expire on their own, can burn after one read, and can be encrypted end
to end in the browser. The owner works on it with coding agents.

This repository holds what the project publishes (the npm packages and the realtime server's
image, README.md's [Packages](README.md#packages)) and the reference host that runs them:
`apps/host-next` and `apps/realtime-node`. A site on Vercel or a Node server lives in a
repository of its own, written by `@lynstack/create-copypaste`, which installs the published
package; self-hosting runs from a checkout
of this one (`pnpm selfhost:up`, docs/deploy/self-hosting.md). Nothing here deploys on its own.

## Before you start

1. Read this file, the `docs/` page of the concern you change, and the `AGENTS.md` of the folder
   you change and of each folder above it.
2. At each step below, follow its workflow. Claude Code loads them as skills; any other agent
   reads the file.

| Step                                      | Workflow                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| Designing or changing a feature, any size | [copypaste-feature-design](.claude/skills/copypaste-feature-design/SKILL.md): the checklist |
| Writing, changing or reviewing a test     | [copypaste-testing](.claude/skills/copypaste-testing/SKILL.md): how tests prove behavior    |
| Before a commit or reporting work done    | [copypaste-finish](.claude/skills/copypaste-finish/SKILL.md): validate, review, commit      |

Where each fact lives, so it is stated once:

| File                                      | Holds                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| `README.md`                               | What the app is, its features, a quick start, what it publishes           |
| `docs/`                                   | Setup, configuration, deployment, operations, how each concern works      |
| `docs/development.md`                     | Running it locally, every command, the packages and what each holds       |
| `CONTRIBUTING.md`, `SECURITY.md`          | How an outside contributor proposes a change, and reports a vulnerability |
| `CODE_OF_CONDUCT.md`                      | How people in the project treat each other, and how to report it          |
| Each package's `README.md`                | What the package holds, its exports, and how a host or a script uses it   |
| `AGENTS.md` (this file)                   | Rules for working on the code: boundaries, invariants, style, commands    |
| `.claude/skills/copypaste-*`              | The workflows above: design review, testing, finishing a change           |
| `apps/host-next/AGENTS.md`                | Next.js's own block, which `next dev` writes there                        |
| `packages/create-copypaste/AGENTS.md`     | The generator, its templates, and the reference host it writes            |
| `packages/db/AGENTS.md`                   | The schema, migrations and their tests                                    |
| `packages/server/AGENTS.md`               | The API's routes: authorization, the clip named, idempotent writes        |
| `packages/react/AGENTS.md`                | The screens: their words, and the UI and UX checklist                     |
| `packages/react/src/pages/clip/AGENTS.md` | The clip page's model, its terms and its test doubles                     |
| `packages/ui/AGENTS.md`                   | The component library: tokens, class recipes, Ark UI                      |

A user-facing limit (for a user, an operator, a host) is stated in the `docs/` page of its
concern, beside the behavior. A guide that names a path, a root script, a commit scope or a
package subpath that doesn't exist fails `tooling/vitest-config/repo-docs.test.ts`.

## Terms

Write code, comments and docs in standard engineering terms: _retry_, _in flight_, _committed_
(the server applied it), _response lost_ (it may or may not have committed), _idempotent_,
_plaintext_, _ciphertext_. Don't paraphrase them. The project's own terms:

- **Clip name**: what follows `#` in `/clip#<name>`, `slug` in code. Whoever has it has the clip.
- **Clip**: one clip created under a name, identified by the name and its `createdAt`. After a
  clip is deleted or expires, a new clip can take the same name; a request about the old one is
  then refused as `replaced`.
- **Creator**: the device holding the clip's owner token.
- **Sealed**, of a clip (the page's `sealed` phase): a burn-after-read clip not yet revealed.
  Elsewhere _seal_ means encrypt (`sealFile`, `SealedCopy`, `text-sealing.ts`).
- **Locked**: an encrypted clip whose key this tab doesn't hold.
- **Clip link**: the clip's own address, `/clip#<name>` (`clipLinkPath`), which names it.
- **Secret link**: a clip link carrying a key (`#<name>.k1<secret>`), opening one of the key's
  slots (slot kind `link`).
- **Read-only link** and **write-only link**: a link of the clip's (`clip_links`, `LinkKind`:
  `#.r1<secret>`, `#.w1<secret>`, each ending in `.e1` on an encrypted clip, `HeldLink`) that
  names no clip and grants only its kind's actions (`LINK_GRANTS`). Its **holder** reaches the
  clip by it alone (`/api/clip/by-link`, `HolderLink`, `LinkedClip`); a read-only link's holder is
  the clip's **reader** (`ReaderView`).
- **Refusal**: an error a person can meet, named by a code in `REFUSALS`.

## Boundaries

- ⚠️ **Ask the owner first**, proposing the full fix with the reason, and wait for approval: a new
  dependency or paid service; the database schema or anything run against a real deployment;
  deleting stored data; a release to npm; the security headers or CSP; the authorization rules;
  the encryption format; the Realtime channels or events; environment variables; the deployment
  region; any user-visible change to how clips expire, burn or are shared; and whether a change
  must stay compatible with an older page, server or stored data. Don't add a compatibility path
  by default, or keep one past its need. Until the first release (`RELEASED_MIGRATIONS` is
  empty) the answer is no: no page, server or browser holds an earlier form, and a stored
  format's version stays 1.
- 🚫 **Never**:
  - Disable a check, weaken a test or add a lint exception to get past an obstacle: stop and
    report instead.
  - Log or expose a clip name, clip content or a secret.
  - Ship the Supabase secret key or any server secret to the browser.
  - Edit a migration a deployment may have applied (`RELEASED_MIGRATIONS`, packages/db/AGENTS.md).
  - Use a deprecated or pre-release API.

## Architecture

These invariants hold everywhere, each kept by the mechanism it names. This list is their one
home; docs/architecture/overview.md links here, and the `docs/architecture/` page each names
says how it is carried out. A change that needs to break one is a design change: ask first.

- **The browser never reaches the data directly.** Every read and write goes through a Route
  Handler, as `service_role` (`DbDriver`). The app's tables have RLS on with no policies; only
  `realtime.messages` has policies, admitting a device to the channels its token names. The
  browser reaches file storage only through short-lived links the server issues (on a proxy host
  when one is set; the proxy holds no secret and decides nothing), and Realtime only on the
  private channels of the clip it shows, or of the free name it waits on
  (docs/architecture/security.md).
- **The clip name is the secret.** Never log a clip name or its content; never put a name in a
  request's path (links carry it in the fragment, `clipLinkPath`; API requests in a header);
  never send it in a `Referer`; never store it as plaintext (browser storage keys come from
  `clipStorageKey`, which hashes it); never render clip data on the server: the clip page is one
  static shell, and the browser loads the clip from the API (docs/architecture/security.md).
- **One table decides who may do what**: `canDo` in `packages/core/src/clip/access.ts`. Route
  Handlers call `assertCan` (`packages/server/src/clip-access.ts`), built on it, and never check
  ownership inline. A grant that outlives the request (a link, a token) is bound to the clip it
  was granted for, never to its name alone, which another clip can take
  (docs/architecture/security.md).
- **Reading never consumes a clip.** A burn-after-read clip is burned only by an explicit
  `POST /api/clip/open`, which exactly one request can win (its creator may still delete it, and
  it still expires). A `GET` never changes what a live clip shows: it only renews a clip kept
  while in use (its expiry, never its version, in `find_and_renew_clip`), and deletes one already
  expired, which every request treats as gone (docs/architecture/security.md, "Burn after
  read").
- **The server never sees a passphrase, a secret link's key, or the plaintext of an encrypted
  clip**: text, file names and file bytes are all ciphertext, and a link's key travels only in
  the fragment (docs/architecture/security.md, "Encryption").
- **Every write is conditional on what it was checked against**, and re-checked on conflict:
  never a check-then-update another request can slip between. docs/architecture/concurrency.md
  lists what each write is conditional on.
- **The user's text is never lost.** A failed save keeps the text and retries; a clip that
  expires or is deleted while open stays readable on screen (docs/architecture/saving.md).
- **Live sync is an enhancement.** Without Realtime the editor still saves and loads through the
  API (docs/architecture/live-sync.md).
- **State the pages of a tab share has one owner that notifies them.** A language switch mounts
  a new page while the old page's saves are still in flight, so what the server told the tab and
  what the tab sent live in one record (`ClipInTab`, its outbox, `TabKeys`) that every write goes
  through and that notifies every page on each change; never two records reconciled on read
  (packages/react/src/pages/clip/AGENTS.md).
- **A write whose response is lost is retried unchanged until the server responds to it for good**
  (`sendUntilAnswered` in `@copypaste/client/outbox`), and commits at most once: a write that
  would change something twice carries the `Idempotency-Key` header, which the server stores with
  the change (`once` in `packages/server/src/idempotency.ts`). Text saves have their own
  mechanism, and only the text savers send them (ESLint `no-restricted-properties` on `saveText`
  and `append`, `packages/react/eslint.config.mjs`). docs/architecture/concurrency.md, "Writes
  sent again", covers each write.
- **Each fact has one source** that everyone who uses it imports: the server, the page, the test
  doubles and the SQL tests. Expiry math and limits live in `@copypaste/core`; each refusal's
  status and words in `REFUSALS` (the database names a refusal by its code). Where a fact must be
  restated (SQL, the docs, `vercel.json`, a standalone page), a test reads both sides. The server
  reaches the database only through the typed functions of `@copypaste/db`, which call SQL
  functions through a `DbDriver`.

## Project Structure

A pnpm workspace run by Turborepo: `apps/host-next` (the Next.js host), `apps/realtime-node`
(our realtime server), the app itself as packages in `packages/`, shared settings and test tools
in `tooling/`, the local and self-hosting stacks in `infra/docker`. docs/development.md lists each
package and maps where each kind of code goes.

- **Every package in `packages/`** reads no environment variable except in the files its
  `eslint.config.mjs` names as `environmentReaders` (`@copypaste/config`'s, a process's entry
  point, a dev tool), and `NODE_ENV`, which bundlers inline (ESLint `settings/no-environment`);
  imports no app; and exports by group, one subpath each (`@copypaste/core/slug`,
  `@copypaste/db/queries`), never one root that loads them all: with no `.` export, a root
  import fails to compile.
- **`apps/host-next` is generated** by `@lynstack/create-copypaste` for its `REFERENCE_HOST`,
  from its `templates/` and `src/generated/`. Change a host file there and run
  `pnpm generate:host`, never the file in `apps/host-next`:
  `apps/host-next/test/generated-host.test.ts` fails on a difference, and is fixed in the
  generator, never in the host or the test. Only the host's tests and their tools, `app/(host)`,
  and its guides (`AGENTS.md`, `CLAUDE.md`, `README.md`) are its own
  (packages/create-copypaste/AGENTS.md).
- **`apps/host-next` is a thin host**: Next.js routing, and the wiring that reads the host's
  environment and passes the packages their config. docs/development.md maps where each kind of
  code goes in it, `@copypaste/host`, `@copypaste/next` and `@copypaste/react`.
- **`@copypaste/react` follows Feature-Sliced Design v2.1**: put code in the lowest layer every user
  of it can reach, and nowhere higher. A layer imports only from layers below it, and other slices
  only through their `index.ts`. ESLint and Steiger enforce it: never silence them, move the code
  instead.

## Code Style

**Write code a reader who skims can't misread.** Agents read a name, a signature and the
first line of a doc, and build on what they promise; most bugs here started where that promise
was wrong.

- A name says everything the code changes. A function that writes doesn't take a read-only or
  past-tense name (`find…`, `get…`, `reverted…`) unless its doc's first line says what it writes;
  a predicate (`is…`, `…Matches`) changes nothing and compares exactly what its name says.
- One rule, one name. Two functions with near names and different rules get names that say how
  they differ, or become one.
- A doc or comment that lists cases, callers or outcomes lists all of them, including what
  `false` and `null` mean. When you change a function, re-read its doc and every comment that
  names it (`grep` the name); when you change what it takes, returns or writes, also the docs of
  its callers and of each type the change flows through, in the same change, though the diff
  leaves their lines alone. A doc sits directly on what it
  describes: a helper added beside a function goes above that function's doc, never between.
- A condition that decides whether a hook, effect or function runs at all gets a name (a
  variable, or the function's own name), not a place inside a combined early return.

**Comments**: only when needed, and short. First try better names or a smaller function. A needed
comment says _why_ (a constraint, a trade-off, a browser quirk, a security reason) in one or two
lines, in standard terms. It never restates the code or its history ("no longer", "used to", "now"):
that belongs in commit messages. Doc comments (`/** */`) go on exports only where the name and
signature leave something a caller must know (units, what `null` means, side effects, who may call
it). When the docs, an AGENTS.md, a comment and the code state the same fact, change them together.

**Contracts and categories**:

- A contract between two places is one constant both import (a header, a storage key, a form
  field, an event name, a code the other side recognizes), never two matching literals. Each kind
  is spelled as its platform spells it, checked by `NAME_CASE` in `tooling/vitest-config`: our
  headers `x-kebab-case`; cookies, query parameters, form fields, JWT claims and log events
  `snake_case`; refusal codes `camelCase`, like the API's JSON fields; Realtime events
  `kebab-case`; browser storage keys under `appStorageKey` (`copypaste:`), a clip's from
  `clipStorageKey` (ESLint `storage/named-keys` refuses a string or template literal written in
  place at a Web Storage or IndexedDB call). After release, a name already used outside the code
  (a cookie, a stored key, an event a tab open across a deploy speaks, a claim or hint in an
  applied migration) is renamed only after
  asking the owner whether the old one still needs handling.
- A case of a growing category (endpoints that skip a check, statuses, kinds, languages) is an
  entry in a named list or a `Record` keyed by the union, so a missing case fails to compile;
  never `x === "a" || x === "b"` inline. A rule checked in more than one place (who may see the
  text, what may reach storage) is one named function, which every path it guards calls
  (`keptBack`).

**Files**: file and folder names are kebab-case (ESLint `naming/kebab-case`), identifiers inside
follow TypeScript (`ClipEditor`); tools fix the exceptions (Next.js params and special files,
Supabase's migration names). A file that is one concept, an interface included, is named for it
(`storage-driver.ts`). A suffix
names a file's role beside its module: `.test`, `.spec` (e2e), `.contract`, `.integration`
(against the local Supabase), `.conformance` (the realtime protocol's suite against a running
server), `.config` (a tool's or host's settings), `.types` (the types a module exchanges, split
out of it). `.d.ts` is only for declarations. One job per file: a hook doing several jobs, or a
module past 300 lines, is split by job before more is added.

**Logging**: a server logs only through `createLogger` from `@copypaste/logger`, one JSON line,
never a vendor SDK and never an error's message (it can quote a clip; a `LoggableError`'s is
safe). A new event is an entry, with its allowed fields named by OpenTelemetry's semantic
conventions, in the registry of the code that logs it: `packages/server/src/log-events.ts`,
`packages/host/src/log/log-events.ts`, `apps/realtime-node/src/log-events.ts`. A line names a
route by its template, never a path or a value that could hold a clip name or content.

**TypeScript and React**:

- Validate everything from the network at the boundary with the Valibot schemas in
  `@copypaste/protocol/api`: routes parse requests with them, the client checks responses.
- React Compiler is on: write plain components and hooks. Use `useCallback`/`useMemo` only where
  a stable identity is part of the contract or a measured cost demands it. Effects synchronize
  with something outside React; derived state is computed during render.

**Tools enforce the rest** (fix the code, never the rule): `strict` TypeScript (`tsc`); no `any`,
no `@ts-ignore`, no non-null `!` (narrow with a guard; in a test use `defined`), no deprecated API
(`@typescript-eslint/no-deprecated`), comments within 100 columns (`@stylistic/max-len`), and
`max-lines` 300 per module, blank lines and comments aside (tests and the generated
`database.types.ts` are exempt).

## UI and Language

- Screens, their words and the UI and UX checklist: packages/react/AGENTS.md. Tokens, class
  recipes and Ark UI: packages/ui/AGENTS.md.
- Everything in the repository is in American English. The interface speaks English and
  Vietnamese, every word from the catalogs (packages/react/AGENTS.md).

## Dependencies

- Add one only when its value clearly outweighs its cost in bundle size, upkeep and attack
  surface (ask first). Prefer the platform (Web Crypto, `fetch`, `Intl`) and what is installed.
- Add packages at their latest stable version, looked up, not recalled. Update by hand
  (`pnpm outdated`) to releases at least a day old, the age pnpm enforces; never add a
  `minimumReleaseAgeExclude`: pick an older version instead.
- Check the official documentation before using an API; for Next.js, the installed version's
  guides (References), which differ from older ones.

## Commands

docs/development.md has the setup (Node 26 by `nvm use`, without which `import/order` sorts
differently from CI; the local stacks; `apps/host-next/.env.local`) and every command. What to
run for what you changed; CI (`.github/workflows/ci.yml`) runs each, or the check it stands
for, on every push and pull request:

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

The local stacks are `pnpm stack:up supabase|standalone`, never the Supabase CLI's; both migrate
through `pnpm db:migrate`, as a host does. Every command a person or CI runs is a script in
`package.json`; a command run more than once becomes a script, listed in docs/development.md's
Commands table.

## Working Method

### Read before you rely

A name, a doc comment or a search excerpt is a claim about the code, not the code. Before you build
on a function or describe what it does (in docs, a comment, an estimate or an answer to the owner),
read the whole function, its guards and every caller: an excerpt can cut off the line that decides
it, and a name can read as a question while the call writes. A number states what it assumes. When a
claim leads to a task or a design decision, a test pins the behavior it rests on. When the code and
its name or doc disagree, fix the name or the doc in the same change.

### Share a mechanism before you build a second

Features here broke the same way, one after another, because each built its own answer to a
problem another had already solved: encryption, then burn-after-read, then the expiry each
tracked their own lost writes.

- **The second user of a mechanism extracts it.** When a feature needs what another built for
  itself (pending writes, retries, a fence, a guard, a per-tab record), first move it into a
  shared module both use, with its tests, in a commit of its own; then build the feature on it.
  A commit body saying "as X does" or "like X" with no shared call is the warning sign.
- **A rule names what keeps it**: a shared module, a type, a SQL function, a lint rule or a test.
  A principle nothing can keep yet goes on the design checklist (copypaste-feature-design).
  Mechanism details live in `docs/` and the code's docs, not in the rules.

### Fix the cause, the standard way

Find why a problem happens, then fix that cause the way the platform and established apps do,
everywhere it occurs: search the repository for other places with the same cause. A change's
size, or what it touches, is never a reason to recommend a narrower one. When the cause sits in
the API contract, a Realtime event, the schema or a SQL function, the fix changes it (a new
migration, a new contract), proposed to the owner as "Boundaries" requires, rather than a client
workaround or a cost the user pays in requests. Compare options by how they hold up over time.
Signs of a patch, to replace with the real fix:

- special-casing one clip state, browser or route while the shared cause stays;
- relying on an order or a timing that happens to work (a `setTimeout` to "let state settle");
- catching and ignoring an error to hide a symptom;
- working around a contract in the client (an extra round trip, a retry, a guess);
- restoring an earlier approach that brings back the problem it fixed.

### Parallel work

A worktree branches from the local branch the work belongs on, never its `origin/` copy, which
can be behind. Merge each worktree back before starting the next that touches the same files, and
remove it once merged. Code is moved or split from the current branch, and its tests pass
unchanged before anything else changes. On such a branch, `pnpm test:mutation --base main`
mutates only what the branch changed.

## Git

- One logical change per commit, in [Conventional Commits
  1.0.0](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): subject`. The type is one
  of `feat`, `fix`, `docs`, `style` (formatting alone), `test`, `refactor`, `perf`, `build`, `ci`,
  `chore`. The scope is the name of the folder the change touches under `apps/`, `packages/` or
  `tooling/`, or `infra` for `infra/`, left out when it spans several: `fix(react)`,
  `fix(host-next)`, `test(realtime-conformance)`, `refactor(create-copypaste)`, `chore(infra)`;
  `realtime` is `packages/realtime`, the realtime server `realtime-node`. The subject is
  lowercase, imperative, with no trailing period ("fix(react): sync clips larger than one
  Realtime message"). A change that breaks a published package's API marks it with `!` and a
  `BREAKING CHANGE:` footer. The body says why when it is not obvious, and names each mutation
  run (copypaste-testing).
- The owner's work is committed to `main`, with no pull request; an outside contributor opens a
  pull request against `main` (CONTRIBUTING.md). CI (`.github/workflows/ci.yml`) runs on every
  push to `main` and every pull request, and must pass on each.
- Never commit `.env` or any secret. A new environment variable goes into the registry
  `@copypaste/config/variables` (`packages/config/src/variables`) with its comment and the hosts
  that read it, which writes every host's `.env.example` (`pnpm generate:host`), and into the
  `docs/` page of its concern (`S3_*` in docs/file-storage.md), which docs/configuration.md lists
  or links to.

## References

- Next.js docs for the installed version: `apps/host-next/node_modules/next/dist/docs/`.
- Class recipes: `packages/ui/node_modules/@lynstack/class-recipe/skills/class-recipe/SKILL.md`.
- Ark UI v6 migration: https://github.com/chakra-ui/ark/blob/v6/V6_MIGRATION_GUIDE.md.
- Feature-Sliced Design: https://fsd.how.
