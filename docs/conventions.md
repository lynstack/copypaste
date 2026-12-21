# Conventions

This page is for anyone who changes the code. It says how code, comments, names and files are
written here, and what keeps each rule. [Interface](interface.md) has the same for screens and
styles, [Overview](architecture/overview.md#principles) the principles the design rests on, and
[CONTRIBUTING.md](../CONTRIBUTING.md) how a change is tested and submitted.

Tools enforce what they can: where a rule names one, fix the code, never the rule. An exception
that looks necessary is raised with the maintainer first.

## Names and docs

**Write code a reader who skims can't misread.** People read a name, a signature and the first
line of a doc, and build on what they promise; most bugs here started where that promise was
wrong.

- A name says everything the code changes. A function that writes doesn't take a read-only or
  past-tense name (`find…`, `get…`, `reverted…`) unless its doc's first line says what it writes;
  a predicate (`is…`, `…Matches`) changes nothing and compares exactly what its name says.
- One rule, one name. Two functions with near names and different rules get names that say how
  they differ, or become one.
- A doc or comment that lists cases, callers or outcomes lists all of them, including what
  `false` and `null` mean. A change to a function updates its doc and every comment that names
  it, and a change to what it takes, returns or writes also the docs of its callers and of each
  type the change flows through. A doc sits directly on what it describes: a helper added beside a
  function goes above that function's doc, never between.
- A condition that decides whether a hook, effect or function runs at all gets a name (a
  variable, or the function's own name), not a place inside a combined early return.

## Comments

Only when needed, and short: first try better names or a smaller function. A needed comment says
_why_ (a constraint, a trade-off, a browser quirk, a security reason) in one or two lines, within
100 columns (ESLint `@stylistic/max-len`). It never restates the code or its history ("no longer",
"used to", "now"): that belongs in commit messages.

Doc comments (`/** */`) go on exports only where the name and signature leave something a caller
must know: units, what `null` means, side effects, who may call it.

Code, comments and docs use standard engineering terms: _retry_, _in flight_, _committed_ (the
server applied it), _response lost_ (it may or may not have committed), _idempotent_, _plaintext_,
_ciphertext_. Don't paraphrase them. The project's own are in
[Overview](architecture/overview.md#terms). Everything in the repository is in American English.

## Contracts and categories

- A contract between two places is one constant both import (a header, a storage key, a form
  field, an event name, a code the other side recognizes), never two matching literals.
- Each kind of shared name is spelled as its platform spells it, checked by `NAME_CASE` in
  `tooling/vitest-config`:

  | Name                                                           | Spelled        |
  | -------------------------------------------------------------- | -------------- |
  | Our HTTP headers                                               | `x-kebab-case` |
  | Cookies, query parameters, form fields, JWT claims, log events | `snake_case`   |
  | Refusal codes, like the API's JSON fields                      | `camelCase`    |
  | Realtime events                                                | `kebab-case`   |

- A browser storage key comes from `appStorageKey` (`copypaste:`), a clip's from `clipStorageKey`.
  ESLint `storage/named-keys` refuses a string or template literal written in place at a Web
  Storage or IndexedDB call.
- A case of a growing category (endpoints that skip a check, statuses, kinds, languages) is an
  entry in a named list or a `Record` keyed by the union, so a missing case fails to compile;
  never `x === "a" || x === "b"` inline.
- A rule checked in more than one place (who may see the text, what may reach storage) is one
  named function, which every path it guards calls (`keptBack`).

## Files and packages

- File and folder names are kebab-case (ESLint `naming/kebab-case`), identifiers inside follow
  TypeScript (`ClipEditor`); tools fix the exceptions (Next.js params and special files,
  Supabase's migration names). A file that is one concept, an interface included, is named for it
  (`storage-driver.ts`).
- A suffix names a file's role beside its module: `.test`, `.spec` (e2e), `.contract`,
  `.integration` (against the local Supabase), `.conformance` (the realtime protocol's suite
  against a running server), `.config` (a tool's or host's settings), `.types` (the types a module
  exchanges, split out of it). `.d.ts` is only for declarations.
- One job per file: a hook doing several jobs, or a module past 300 lines, is split by job before
  more is added (ESLint `max-lines`, blank lines and comments aside; tests and the generated
  `database.types.ts` are exempt).
- A package in `packages/` imports no app, and exports by group, one subpath each
  (`@copypaste/core/slug`, `@copypaste/db/queries`), never one root that loads them all: with no
  `.` export, a root import fails to compile.
- A package reads no environment variable except in the files its `eslint.config.mjs` names as
  `environmentReaders` (`@copypaste/config`'s, a process's entry point, a dev tool), and
  `NODE_ENV`, which bundlers inline (ESLint `settings/no-environment`).
- `@copypaste/react` follows [Feature-Sliced Design](https://fsd.how) v2.1: code goes in the lowest
  layer every user of it can reach, and nowhere higher. A layer imports only from layers below it,
  and other slices only through their `index.ts`. When ESLint or Steiger refuses an import, move
  the code.

[Development](development.md#how-the-code-is-organized) maps where each kind of code goes.

## TypeScript and React

- `strict` TypeScript; no `any`, no `@ts-ignore`, no non-null `!` (narrow with a guard; in a test
  use `defined`), no deprecated API (`@typescript-eslint/no-deprecated`).
- Everything from the network is validated at the boundary with the Valibot schemas in
  `@copypaste/protocol/api`: routes parse requests with them, the client checks responses.
- React Compiler is on: write plain components and hooks. Use `useCallback`/`useMemo` only where
  a stable identity is part of the contract or a measured cost demands it. Effects synchronize
  with something outside React; derived state is computed during render.

## Logging

A server logs only through `createLogger` from `@copypaste/logger`, one JSON line, never a vendor
SDK and never an error's message (it can quote a clip; a `LoggableError`'s is safe). A line names a
route by its template, never a path or a value that could hold a clip name or content.

A new event is an entry, with its allowed fields named by OpenTelemetry's semantic conventions, in
the registry of the code that logs it: `packages/server/src/log-events.ts`,
`packages/host/src/log/log-events.ts` or `apps/realtime-node/src/log-events.ts`.

## Settings

A new environment variable goes into the registry `@copypaste/config/variables`
(`packages/config/src/variables`) with its comment and the hosts that read it, which writes every
host's `.env.example` (`pnpm generate:host`), and into the page of its concern here (`S3_*` in
[File storage](file-storage.md)), which [Configuration](configuration.md) lists or links to.

## Dependencies

- Add one only when its value clearly outweighs its cost in bundle size, upkeep and attack
  surface. Prefer the platform (Web Crypto, `fetch`, `Intl`) and what is installed.
- Add packages at their latest stable version. Update by hand (`pnpm outdated`) to releases at
  least a day old: `pnpm-workspace.yaml` sets `minimumReleaseAge` to 1440 minutes, which makes it
  strict, so pnpm refuses a newer release instead of installing it. Only the owner's own packages,
  `@lynstack/*`, are in `minimumReleaseAgeExclude`, so a release of them can be used the day it is
  published; never add another entry: pick an older version instead.
