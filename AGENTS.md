# CopyPaste — Agent Instructions

## Project Context

A temporary online clipboard: paste text or files at `/clip#<any-name>`, open the link on another
device. Clips sync live, expire on their own, can burn after one read and can be encrypted end to
end in the browser. The owner works on it with coding agents.

This repository holds the app as what it publishes (README.md's [Packages](README.md#packages)
lists each: the npm packages and the realtime server's image) and the reference host that runs
them: `apps/host-next` and `apps/realtime-node`. A site on Vercel or a Node server lives in a
repository of its own, which `@lynstack/create-copypaste` writes and which installs the published
package; self-hosting runs from a checkout of this repository (`pnpm selfhost:up`,
docs/deploy/self-hosting.md). Nothing here deploys anywhere on its own.

Where each fact lives, so it is stated once:

| File                                      | Holds                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| `README.md`                               | What the app is, its features, a quick start, what it publishes           |
| `docs/`                                   | Setup, configuration, deployment, operations, how each concern works      |
| `docs/development.md`                     | Running it locally, every command, the packages and what each holds       |
| `CONTRIBUTING.md`, `SECURITY.md`          | How an outside contributor proposes a change, and reports a vulnerability |
| `CODE_OF_CONDUCT.md`                      | How people in the project treat each other, and how to report it          |
| Each package's `README.md`                | What the package holds, its exports, and how a host or a script uses it   |
| `AGENTS.md` (this file)                   | How to work on the code: rules, validation, review                        |
| `apps/host-next/AGENTS.md`                | Next.js's own block, which `next dev` writes there                        |
| `packages/create-copypaste/AGENTS.md`     | The generator, its templates, and the reference host it writes            |
| `packages/db/AGENTS.md`                   | The schema, migrations and their tests                                    |
| `packages/server/AGENTS.md`               | The API's routes: authorization, the clip named, writes carried out once  |
| `packages/react/AGENTS.md`                | The screens: their words, and the UI and UX checklist                     |
| `packages/react/src/pages/clip/AGENTS.md` | The clip page's model and its test doubles, where most bugs have been     |
| `packages/ui/AGENTS.md`                   | The component library: tokens, class recipes, Ark UI                      |

Read this file, the `docs/` page of the concern you change, and the scoped AGENTS.md of the
folder you change and of each folder above it, before a change. A limit a person meets (a user,
an operator, a host) is stated in the `docs/` page of its concern, beside the behavior. A guide
that names a path, a root script, a commit scope or a package subpath that doesn't exist fails
`tooling/vitest-config/repo-docs.test.ts`.

## Boundaries

- ⚠️ **Ask first:** A new dependency or paid service, the database schema or anything run
  against a real deployment, deleting stored data, a release to npm, the security headers or
  CSP, the authorization rules, the encryption format, the Realtime channels or events,
  environment variables, the deployment region, any user-visible change to how clips expire,
  burn or are shared, and whether a change must stay compatible with an older page, server or
  stored data: ask rather than add a compatibility path by default, or keep one past its need.
  Until the first release (`RELEASED_MIGRATIONS` is empty) the owner's answer is no: no page,
  server or browser holds an earlier form, and a stored format's version stays 1.
  Propose the full fix with the reason and wait for approval.
- 🚫 **Never:** Disable a check, weaken a test or add a lint exception to get past an obstacle;
  stop and report instead. Log or expose a clip name, clip content or a secret. Ship the
  Supabase secret key or any server secret to the browser. Edit a migration a deployment may have
  applied (`RELEASED_MIGRATIONS` lists them, packages/db/AGENTS.md). Use a deprecated or
  pre-release API.

## Before you commit

1. Read the scoped AGENTS.md of each folder you change, and `grep` every name you rename or whose
   meaning you change, in the code, the comments and every `.md` file. When a type or category
   gains a case (a key kind, a source, an outcome), `grep` the words that describe its old cases
   too ("a passphrase", "this tab or device"): a doc that lists them no longer lists all.
2. Run what "Commands" lists for what you changed; `pnpm check` always.
3. Prove each new or changed test by mutation, and name each mutation in the commit body.
4. Review your own diff ("Review your own work before you report it done"); have a risky change
   reviewed fresh too.
5. One logical change per commit, in Conventional Commits ("Git").

## Project Structure

A pnpm workspace run by Turborepo: `apps/host-next` (the Next.js host) and `apps/realtime-node`
(our realtime server), the app itself as packages in `packages/`, shared settings and test tools
in `tooling/`, the local stacks and the self-hosting stack in `infra/docker`.
docs/development.md lists each package and what it holds. Every package in `packages/`:

- reads no environment variable, but in the files its `eslint.config.mjs` names as
  `environmentReaders` (`@copypaste/config`'s, a process's entry point, a dev tool), and
  `NODE_ENV`, which bundlers write in (ESLint `settings/no-environment`);
- imports no app;
- exports by group, one subpath each (`@copypaste/core/slug`, `@copypaste/db/queries`), never one
  root that loads them all: it has no `.` export, so a root import fails to compile.

`apps/host-next` is generated: `@lynstack/create-copypaste` writes it, for its `REFERENCE_HOST`,
from its `templates/` and `src/generated/`. Change a host file there and run
`pnpm generate:host`, never the file in `apps/host-next`:
`apps/host-next/test/generated-host.test.ts` fails on a file that differs from what the generator
writes, and is fixed in the generator, never by editing the host or the test. Only the host's
tests and their tools, everything in `app/(host)`, and its own guides (`AGENTS.md`, `CLAUDE.md`,
`README.md`) are its own (packages/create-copypaste/AGENTS.md).

`apps/host-next` is a thin host: Next.js routing, and the wiring that reads this host's
environment and hands the packages their config. docs/development.md maps where each kind of
code goes in it, `@copypaste/host`, `@copypaste/next` and `@copypaste/react`. `@copypaste/react`
follows Feature-Sliced Design v2.1: put code in the lowest layer that every user of it can reach,
and nowhere higher. A layer imports only from layers below it, and other slices only through
their `index.ts`; ESLint and Steiger enforce it: never silence them, move the code instead.

## Engineering Decisions

### Architecture

These hold everywhere, each kept by the mechanism it names; this list is their one home, which
docs/architecture/overview.md links to. A change that needs to break one is a design change: ask
first. How each is carried out is in the `docs/architecture/` page it names.

- **The browser never reaches the data directly.** Every read and write goes through a Route
  Handler, as `service_role` (`DbDriver`). The app's tables have RLS on with no policies; only
  `realtime.messages` has policies, admitting a device to the channels its token names. The
  browser talks to file storage only through short-lived links the server issues (on a proxy
  host when one is set; the proxy holds no secret and decides nothing) and to Realtime only on
  the private channels of the clip it shows, or of the free name it waits on
  (docs/architecture/security.md).
- **The clip name is the secret.** Whoever has the URL has the clip. Never log a clip name or its
  content, never put it in a request's path (the app's links carry it in the fragment,
  `clipLinkPath`; an API request in a header), never send it in a `Referer`, never store it in
  plain form (browser storage keys come from `clipStorageKey`, which hashes it), and never render
  clip data on the server: the clip page is one static shell, and the browser loads the clip from
  the API (docs/architecture/security.md).
- **One table decides who may do what**: `canDo` in `packages/core/src/clip/access.ts`. Route
  Handlers call `assertCan` (`packages/server/src/clip-access.ts`), built on it; they never check
  ownership inline. A grant that outlives the request (a link, a token) is bound to the clip it
  was granted for, never to its name alone, which another clip can take
  (docs/architecture/security.md).
- **Reading never consumes a clip.** A burn-after-read clip is burned only by the explicit
  `POST /api/clip/open`, which exactly one request can win (its creator may still delete it, and
  it still expires). A `GET` never changes what a live clip shows: it only renews a clip kept
  while in use (its expiry, never its version, in `find_and_renew_clip`), and deletes one already
  expired, which every request treats as gone (docs/architecture/security.md, "Burn after
  read").
- **The server never sees a passphrase, a secret link's key or plaintext of an encrypted clip**:
  text, file names and file bytes are all ciphertext, and a link's key travels in the fragment
  alone (docs/architecture/security.md, "Encryption").
- **Every write is conditional on what it was checked against**, and re-checked on conflict:
  never a check-then-update a concurrent request can slip between.
  docs/architecture/concurrency.md lists what each write is conditional on.
- **The user's text is never lost.** A failed save keeps it and retries; a clip that expires or
  is deleted while open stays readable on screen (docs/architecture/saving.md).
- **Live sync is an enhancement.** Without Realtime the editor still saves and loads through the
  API (docs/architecture/live-sync.md).
- **State the pages of a tab share has one owner that tells.** A language switch mounts a new
  page while the old one's saves still run, so what the server told the tab and what the tab sent
  lives in one record (`ClipInTab`, its outbox, `TabKeys`) that every write goes through and that
  tells every page each time it changes; never two records reconciled when read. The clip page's
  AGENTS.md says how.
- **A write whose answer is lost goes again, the same, until the server answers it for good**
  (`sendUntilAnswered` in `@copypaste/client/outbox`), and lands at most once: one that would
  change something twice names itself with the `Idempotency-Key` header, which the server keeps
  with the change (`once` in `packages/server/src/idempotency.ts`). Text saves keep their own
  mechanism, and only the text savers send them (ESLint `no-restricted-properties` on `saveText`
  and `append`, `packages/react/eslint.config.mjs`). docs/architecture/concurrency.md, "Writes
  sent again", has each write's case.
- **Each fact has one source** that everyone who uses it imports: the server, the page, the test
  doubles and the SQL tests. Expiry math and limits live in `@copypaste/core`, each refusal's
  status and words in `REFUSALS` (the database names a refusal by its code). Where a fact must be
  restated (SQL, the docs, `vercel.json`, a standalone page), a test reads both sides. The server
  reaches the database only through the typed functions of `@copypaste/db`, which call SQL
  functions through a `DbDriver`.

### Code Style

- **Write code a reader skimming it can't misread.** Agents read a name, a signature and the first
  line of a doc, and build on what they promise. Most bugs here started where that promise was
  wrong. So:
  - A name says everything the code changes. A function that writes doesn't take a read-only
    or past-tense name (`find…`, `get…`, `reverted…`) unless its doc's first line says what it
    writes; a predicate (`is…`, `…Matches`) changes nothing and compares exactly what its name
    says.
  - One rule, one name. Two functions with near names and different rules (two `deletes…`
    predicates, each deciding what goes its own way) get names that say how they differ, or
    become one.
  - A doc or comment that lists cases, callers or outcomes lists all of them, including what
    `false` and `null` mean. When you change a function, re-read its doc and every comment that
    names it (`grep` the name) in the same change, and when you change what it takes, returns or
    writes, the docs of its callers and of each type the change flows through, though the diff
    leaves their lines alone. A doc sits directly on what it describes: a helper added beside a
    function goes above that function's doc, never between them.
  - A condition that decides whether a hook, effect or function runs at all gets a name (a
    variable, or the function's own name), not a place inside a combined early return.
- **Comment only when necessary, and keep it short.** If code needs a comment to be understood,
  first rewrite it: better names, a smaller function. A needed comment says _why_ (a constraint,
  a trade-off, a browser quirk, a security reason) in one line, two at most, within 100 columns
  (ESLint `@stylistic/max-len`). It never restates the code, nor its history ("no longer", "used
  to", "now"): that lives in commit messages. Doc comments (`/** */`) go on exports only where the
  name and signature leave something a caller must know (units, what `null` means, side effects,
  who may call it). When the docs, AGENTS.md, a comment and the code state the same fact, change
  them together.
- **A contract between two places is one constant both import**: a header, a storage key, a form
  field, an event name, a code the other side recognizes. Never two matching literals. Each kind is
  spelled the way its platform spells it, and a test beside its registry checks it (`NAME_CASE` in
  `tooling/vitest-config`): our own headers `x-kebab-case`; cookies, query parameters, form fields,
  JWT claims and log events `snake_case`; refusal codes `camelCase`, like the API's JSON fields;
  Realtime events `kebab-case`; browser storage keys under `appStorageKey` (`copypaste:`), a
  clip's from `clipStorageKey` (ESLint `storage/named-keys` refuses a key written in place, a
  string or template literal, at a Web Storage or IndexedDB call). Once released, a name already
  in use outside the code (a cookie, a stored key, an event a tab open across a deploy speaks, a
  claim or hint in an applied migration) is renamed only after asking the owner whether the old
  one still needs handling.
- **A case of a category that grows is an entry, not a condition.** Endpoints that skip a check,
  statuses, kinds, languages: a named list, or a `Record` keyed by the union so a missing case
  fails to compile, rather than `x === "a" || x === "b"` inline or repeated in several places.
  A rule checked in more than one place (who may see the text, what may reach storage) is one
  named function, method or getter, which every path it guards calls (`keptBack`).
- **File and folder names are kebab-case** (`clip-editor.tsx`), identifiers inside follow
  TypeScript (`ClipEditor`); tools fix the exceptions (Next.js params and special files, Supabase's
  migration names; ESLint `naming/kebab-case`). A part after a dot names a file's role beside the
  module it belongs to: `.test`, `.spec` (e2e), `.contract`, `.integration` (against the local
  Supabase), `.conformance` (the realtime protocol's suite against a running server), `.config`
  (a tool's or a host's settings), and `.types` for the types a module exchanges, split out of
  it. A file that is one concept, an interface included, is named for it (`storage-driver.ts`);
  `.d.ts` is only for declarations.
- **A server logs only through `createLogger` from `@copypaste/logger`**: one JSON line on stdout
  or stderr that the host ships on; never a vendor SDK, and never an error's message, which can
  quote a clip, but a `LoggableError`'s, worded from names alone. A new event is an entry in the
  registry of the code that logs it, with the fields it may carry, named by OpenTelemetry's
  semantic conventions: the API's `packages/server/src/log-events.ts`, a host's
  `packages/host/src/log/log-events.ts`, the realtime server's
  `apps/realtime-node/src/log-events.ts`. A line names a route by its template, never a path or a
  value that could hold a clip name or content.
- TypeScript is `strict`. No `any`, no `@ts-ignore`, and no non-null `!` (ESLint
  `no-non-null-assertion`): narrow with a guard, or in a test take the value through `defined`.
  Validate everything from the network at the boundary with the Valibot schemas in
  `@copypaste/protocol/api`: the routes parse requests with them, the client checks answers.
- React Compiler is on: write plain components and hooks. Use `useCallback`/`useMemo` only where
  a stable identity is part of the contract (an effect dependency, a function a custom hook
  returns) or a measured cost demands it. Effects synchronize with something outside React;
  derived state is computed during render.
- Small files with one job. A hook doing several jobs is split by job before more is added to
  it, and so is a module past 300 lines of code, blank lines and comments aside (ESLint
  `max-lines`; tests and the generated `database.types.ts` are exempt).

### UI

- The screens, the words a person sees, and the UI and UX checklist every screen is checked
  against: packages/react/AGENTS.md.
- Design tokens, class recipes and Ark UI, which the screens use too: packages/ui/AGENTS.md.

### Language

- Code, comments, identifiers, commit messages, AGENTS.md, the docs and every other file in the
  repository are in American English.
- The interface speaks English and Vietnamese, every word from the catalogs:
  packages/react/AGENTS.md.

### Dependencies

- Add a dependency only when its value clearly outweighs its cost in bundle size, upkeep and
  attack surface. Prefer the platform (Web Crypto, `fetch`, `Intl`) and what is already installed.
- Update dependencies by hand (`pnpm outdated`), to releases at least a day old, the age pnpm
  enforces; never add a `minimumReleaseAgeExclude` to get past it: pick an older version instead.
- Add packages at their latest stable version, never a pre-release. Look the version up when
  adding it; do not rely on memory.
- Use only current, recommended APIs, never what the maintainers have deprecated, even if it still
  works (`@typescript-eslint/no-deprecated` is an error). Check the official documentation first;
  for Next.js, the guides of the installed version (References), which differ from older ones.

## Validation

### Commands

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
`package.json`. When a command is run more than once, add a script and list it in
docs/development.md's Commands table.

### Testing

- Every behavior a module owns has a test that fails when the behavior breaks: each API route
  (status codes, authorization, the response shape), each rule in `entities`, each state of the
  autosave and upload queues, and each SQL function, constraint and privilege. Component tests
  use Testing Library by role and label, as a user would.
- **Prove each test by mutation, and say so.** A test that passes is not yet proof. Break the
  line it guards (delete the check, flip the comparison, switch the fake's behavior off), run it,
  see it fail, then restore the line; the commit body names each one run ("Mutated: the file, what
  changed, the test that failed"), so a reviewer can run it again. `pnpm test:mutation` (Stryker)
  breaks every line of the files a change touches since its merge base with `--base` (default
  `origin/main`): each mutant that survives is killed by a test or named in the commit body as
  one that changes no behavior. A bug fix starts with a test that reproduces the bug and fails
  before the fix. Reviews here keep finding tests that pass with their behavior removed, for
  three reasons. Check each one:
  - a fixture default refuses earlier, so the condition under test is never reached (a clip
    with no stored state, refused before its version is compared): each case sets up every
    other condition to pass;
  - the assertion holds either way ("sent nothing" is true of a page that never got that far):
    assert the outcome the user sees (the screen, the words kept) as well as what didn't happen;
  - a double does more or less than the code it stands for (next but one).
- **Enumerate the cases before the code.** For a rule with several inputs, write the cases as
  one table in the test (`it.each`, or a `Record` keyed by the case), covering each clip kind
  and concurrency event of "Review the design before you build" that applies, and write the
  code against it. A case left out of the table is a decision: name it in the test.
- **Test doubles stand for the real code, so they call it.** A fake server or channel asks the
  real rule (`canDo`, `DENIED_CODE`, `REFUSALS`, `fitsBroadcast`) instead of restating it. Where
  it must restate one (a save's version check, the channel a message goes to), its comment
  names the function it mirrors, and a change to that function changes the fake in the same
  commit, with a test that fails if they part. Never write "like the server" above code that
  does something else.
- **No timing luck.** A test pins time and randomness (fake timers, `advance`, a fixed jitter)
  so it passes the same way every run; a write sent again waits a jittered backoff, so a test
  advances past its longest wait. A test that fails one run in a hundred is a bug, in the test or
  the code: find which before retrying it. A wait is named by the constant that sets the delay
  (`TRACK_RETRY_MS`), a helper named for it (`pastTypingBroadcast`), or by the event that ends
  it, never a bare number "past" something nor a real sleep: a number outgrown by its delay turns
  "sent nothing" into a check of nothing. Assert an exact delay one step before it and at it.
- **Tests pass in any order.** Every run is shuffled; a failing one prints its seed for
  `--sequence.seed`. What a test opens that joins module or page state (an autosave's listeners,
  the leave guard, `clipInTab`) it closes, and the teardown checks it, as `autosave.test.ts`'s
  does. Mocks, stubs and timers are restored after every test by `TEST_DEFAULTS`
  (`tooling/vitest-config`), and the DOM by a package's `test/setup.ts`; a suite's hooks don't do
  it again (ESLint `no-restricted-syntax`), so each hook left does work of its own.
- **One copy of each helper, fixture and double.** One a second test file needs moves into the
  slice's `test/` or the package's in the same change; a module mocked in several files is mocked
  by one double they share. A table of cases several sides share lives in one module they all
  run: what the server answers each request (the SQL tests, the routes, the page's fake server)
  in `@copypaste/protocol/cases`, which channels a token admits (both realtime servers and
  Supabase's policies) in `@copypaste/protocol/topic-cases`, which uploads count toward the file
  limit (core and the SQL tests) in `@copypaste/core/live-file-cases`. When a shared case covers
  a hand-written test, its runner asserts all the hand-written test did (what was written,
  deleted, announced) and the hand-written test goes.
- **Assert exactly.** An exact count, the refusal's code, the constant's value: never `>=` on a
  count, a bare `rejects.toThrow()`, or `expect(getBy…).toBeTruthy()`, whose query already
  throws (ESLint `no-restricted-syntax` refuses the last two). Every test asserts, and a
  helper that asserts is named `expect…` or `assert…` (ESLint `vitest/expect-expect`).
- Coverage may not fall: each package's `pnpm test:coverage` fails under the thresholds in its
  `vitest.config.mts`, which sit just under the coverage reached: their `autoUpdate`
  (`KEEP_UNDER_COVERAGE`) raises them as it rises, and the change it writes is committed. Never
  lower them, but for one case: code moved to another package, under thresholds there,
  takes its covered lines along, and the package it left may set its own just under what it then
  reaches. The commit says so. Only these measure no coverage: `packages/copypaste` (re-exports
  alone; its tests check what the build makes), `tooling/e2e` and `tooling/realtime-conformance`
  (suites run against a server) and `tooling/tsconfig` (settings).
- A test reads a file outside its own package only through `repoFile` (`@copypaste/vitest-config`),
  which fails unless turbo.json's test tasks hash that file: else `pnpm check` passes from cache.
- Tests use their own data (`packages/server/src/test/clip-fixtures.ts`), not production limits,
  unless the limit is what they test; a cost made slow on purpose (PBKDF2's iterations) is paid
  only by the test of that cost.

## Working Method

### Read before you rely

A name, a doc comment or a search excerpt is a claim about the code, not the code. Before you
build on a function, or write down what it does (in the docs, a comment, an estimate or an
answer to the owner), read the whole function, its guards and every caller; a
search excerpt can cut off the line that decides it, and a name can read as a question while the
call writes. A number says what it assumes. When the claim leads to a task or a design decision,
a test pins the behavior it rests on. When the code and its name or doc disagree, fix the name or
the doc in the same change.

### Share a mechanism before you build a second

Features here broke the same way, one after another, because each built its own answer to a
problem another had solved for itself: encryption, then burn-after-read, then the expiry each
tracked their own lost changes. So:

- **The second user of a mechanism extracts it.** When a feature needs what another built for
  itself (pending changes, retries, a fence, a guard, a per-tab record), first move that into a
  shared module both use, with its tests, in a commit of its own; then build the feature on it.
  A commit body saying "as X does" or "like X" with no shared call is the sign.
- **A rule names what keeps it.** A rule added to these files names its mechanism (a shared
  module, a type, a SQL function) or its check (a lint rule, a test). A principle nothing can
  keep yet goes on the design review list below. Mechanism details live in `docs/` and the code's
  docs, not in the rules.

### Review the design before you build

Before building or changing a feature, write down, for each item, which shared mechanism handles
it (the outbox and `Idempotency-Key`, `ClipInTab`, `canDo`, `keptBack`, a write's condition under
the row lock) or in one line why it does not apply, and turn each into a case of the tests
("Enumerate the cases before the code"). An item no mechanism covers is a gap: extend or extract
one first ("Share a mechanism before you build a second"), proposed to the owner.

- **Clip kinds**: none yet (a free name), normal, burn-after-read, encrypted under a passphrase
  or a secret link's key (each locked or opened, and a secret link opened without its secret or
  with one cut short), never-expiring, with files, deleted and made again under the same name,
  and the creator versus anyone else with the link. Every request, grant, cached value and answer
  names the clip it is about (its `createdAt`), never the name alone, which another clip can
  take: a change to a clip that exists names it, its route requiring a `ClipRef`
  (`parseClipRef`), or a save `baseCreatedAt` in its body, which `mustExist` requires.
- **Concurrency**: two devices editing, a device changing a setting while another types, two
  pages of one tab (a page shown again after a language switch, beside the old one's saves), a
  clip expiring, burning or being replaced mid-action, a write whose answer is lost (before and
  after the server commits it).
- **What the tab knows**: only the server's answer to the tab, or a load, moves what the tab
  knows of the server; a guess shown before an answer (a flipped switch, a pending expiry) is
  drawn over the server's state, never written into it, and a peer's message is a hint to load.
  A page waiting on shared state listens to every source that can end the wait.
- **Failure**: offline, a slow network, a server error, a closed or backgrounded tab.
- **Security and privacy**: who can call it, what it reveals, what it logs, and how long a
  grant it hands out lasts.
- **UI and UX**: the checklist in packages/react/AGENTS.md.
- **Limits and cost**: the largest clip and file, the hosting plans' limits (Supabase's, Vercel's),
  storage requests, Realtime connections and messages.

A gap that needs a product decision goes to the owner before building.

### Fix the cause, the standard way

Find why a problem happens, then fix that cause the way the platform and established apps do,
everywhere it occurs. Search the repository for every other place with the same cause. The size
of a change is never a reason to recommend a narrower one, and neither is what it touches: when
the cause sits in the API contract, a Realtime event, the schema or a SQL function, the fix
changes it (a new migration, a new contract), proposed to the owner as "Ask first" requires,
rather than a client-side workaround or a cost the user pays in requests. Compare the options
by how they hold up over time, not by how much they leave alone. These are signs of a patch;
replace them with the real fix:

- Special-casing one clip state, browser or route while the shared cause stays.
- Relying on an order or a timing that happens to work (a `setTimeout` to "let state settle").
- Catching and ignoring an error to make a symptom go away.
- Working around a contract in the client (an extra round trip, a retry, a guess) because
  changing the contract or the schema looked like more work.
- Restoring an earlier approach that brings back the problem it fixed.

### Review your own work before you report it done

A change is done when each step below has run and its result is in the report.

1. **Validate.** The commands "Commands" calls for; a UI change seen in a browser against the
   checklist in packages/react/AGENTS.md.
2. **Self-review, every change.** Read the whole diff as a reviewer who did not write it:
   - scope: it does what was asked and nothing more;
   - proof: each new or changed test was seen failing under its mutation;
   - names and docs: every name and doc the diff adds or changes still says everything the code
     does ("Write code a reader skimming it can't misread"), and so does every one it makes
     untrue without touching: the docs of each function whose behavior it changes, of their
     callers, and of the templates, READMEs and other packages that state the same fact;
   - no patch signs left;
   - every statement of a changed fact still agrees across code, comments, the docs and
     AGENTS.md (`grep` the old wording and the identifiers you renamed).
3. **Fresh review, risky changes.** A change is risky when it touches authorization, encryption,
   the schema or a migration, the API contract, Realtime channels or events, storage or
   cleanup, security headers, or spans several slices. Have an agent that has not seen the work
   review the diff with these instructions, not the conversation and not your conclusions. It
   verifies each finding, by running code where it can, and rates it **must-fix** (data loss, a
   security hole, a crash, a broken contract a user can reach), **should-fix** (reachable only by
   misuse, a test that would not catch its bug, or a name or doc a reader skimming it would
   build a wrong assumption on) or **nit**. It reviews what the diff makes untrue outside it, as
   step 2 does. Its findings are claims: check each before acting on it.
4. **Resolve every finding by its cause.** Each one is fixed, rejected with the reason, or
   reported to the owner as debt. When its class was met before (in an earlier commit), the fix
   includes the mechanism or check that stops the class, not only this case. Fixes that could
   break what the checks do not catch get another review round of only the new diff; after three
   rounds, stop and report to the owner.
5. **Report** what was checked, what each review found and how it was resolved, and anything
   left undone. Stop every process you started (dev servers, `pnpm stack:up`) first.

### Parallel work

A worktree for parallel work branches from the local branch the work belongs on, never its
`origin/` copy, which can be behind: a fix was lost once by merging from a worktree that lacked
commits. Merge each worktree back before starting the next that touches the same files, and
remove it once merged. Code is moved or split from the current branch, and its tests pass
unchanged before anything else changes: a split made from an older copy once dropped a fix. On
such a branch, `pnpm test:mutation --base main` mutates what the branch changed alone.

## Workflow

### Git

- One logical change per commit, its message in [Conventional Commits
  1.0.0](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): subject`. The type is one
  of `feat`, `fix`, `docs`, `style` (formatting alone), `test`, `refactor`, `perf`, `build`, `ci`,
  `chore`. The scope is the name of the folder the change touches under `apps/`, `packages/` or
  `tooling/`, or `infra` for `infra/`, left out when it spans several: `fix(react)`,
  `fix(host-next)`, `test(realtime-conformance)`, `refactor(create-copypaste)`, `chore(infra)`;
  `realtime` is `packages/realtime`, the realtime server `realtime-node`. The subject is
  lowercase, imperative, with no trailing period ("fix(react): sync clips larger than one
  Realtime message"). A change that breaks a published package's API marks it with `!` and a
  `BREAKING CHANGE:` footer. The body says why when it is not obvious.
- The owner's work is committed to `main`, with no pull request; an outside contributor opens a
  pull request against `main` (CONTRIBUTING.md). CI (`.github/workflows/ci.yml`) runs on every
  push to `main` and every pull request, and must pass on each.
- Never commit `.env` or any secret. A new environment variable goes into the registry
  `@copypaste/config/variables` (`packages/config/src/variables`) with its comment and the hosts
  that read it, which writes every host's `.env.example` (`pnpm generate:host`), and into the
  `docs/` page of its concern (`S3_*` in docs/file-storage.md), which docs/configuration.md
  lists or links to.

## References

- Next.js docs for the installed version: `apps/host-next/node_modules/next/dist/docs/`.
- Class recipes: `packages/ui/node_modules/@lynstack/class-recipe/skills/class-recipe/SKILL.md`.
- Ark UI v6 migration: https://github.com/chakra-ui/ark/blob/v6/V6_MIGRATION_GUIDE.md.
- Feature-Sliced Design: https://fsd.how.
