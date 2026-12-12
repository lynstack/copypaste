---
name: copypaste-testing
description: How tests in the CopyPaste repository must be written and proven. Use this whenever you write, change, fix or review a test anywhere in this repo (unit, component, SQL, route, e2e, a test double or fixture), and whenever a change adds behavior that needs a test, including a bug fix, even if the user never says "test". Covers mutation-proving each test, case tables, fake servers that call the real rules, fake timers, test isolation, exact assertions, shared fixtures and coverage thresholds.
---

# Testing in CopyPaste

Reviews in this repository keep finding tests that pass with their behavior removed. Every rule
below exists because a test like that let a bug through. Read the docs of what
you test too: docs/architecture/clip-page.md describes the clip page's fake server, `world`,
`openTab()` and the request holds; docs/database.md says where SQL tests go.

## What needs a test

Every behavior a module owns has a test that fails when the behavior breaks: each API route
(status codes, authorization, response shape), each rule in `entities`, each state of the
autosave and upload queues, and each SQL function, constraint and privilege. Component tests use
Testing Library by role and label, as a user would. A bug fix starts with a test that reproduces
the bug and fails before the fix.

## Enumerate the cases before the code

For a rule with several inputs, write the cases as one table in the test (`it.each`, or a
`Record` keyed by the case) and write the code against it. Cover each clip kind, each
state change and each concurrency event from the design checklist that applies
(copypaste-feature-design). A case left
out of the table is a decision: name it in the test, with why.

## Prove each test by mutation

A passing test is not yet proof: it must fail when the line it guards breaks. Two ways show it,
by what the change touches:

- **TypeScript source of a package with tests**: `pnpm test:mutation` (Stryker) mutates every
  line of the files the change touches since its merge base with `--base` (default
  `origin/main`; `--base main` on a branch of local `main`, `--base HEAD` for uncommitted
  work). Each surviving mutant is killed by a new test, or named in the commit body as one that
  changes no behavior. Don't also break those lines by hand.
- **What Stryker doesn't mutate** (SQL, a test double or fixture, a word catalog, a template, an
  end-to-end or integration test, a config): break the line by hand (delete the check, flip the
  comparison, switch the fake's behavior off), run the test, see it fail, then restore the line.

The commit body says what was run in a line or two, so a reviewer can repeat it, not a log of
every mutant:

```
Mutation: pnpm test:mutation --base HEAD killed every mutant of clip-access.ts but one, which
only reorders two checks that refuse alike. By hand: find_and_renew_clip without its expiry
check; "treats an expired clip as gone" failed.
```

Check every test you write or review for these three causes, which account for most hollow
tests here; a mutation that doesn't fail its test points to one of them:

1. **A fixture refuses earlier**, so the condition under test is never reached (a clip with no
   stored state is refused before its version is compared). Set up every other condition to
   pass, so only the one under test can fail.
2. **The assertion holds either way.** "Sent nothing" is also true of a page that never got that
   far. Assert the outcome the user sees (the screen, the text kept) as well as what didn't
   happen.
3. **A test double does more or less than the code it stands for** (next section).

## Test doubles call the real code

A fake server or channel asks the real rule (`canDo`, `DENIED_CODE`, `REFUSALS`, `fitsBroadcast`)
instead of restating it. Where a fake must restate one (a save's version check, the channel a
message goes to), its comment names the function it mirrors; a change to that function changes
the fake in the same commit, with a test that fails if they diverge. Never write "like the
server" above code that does something else.

## One copy of each helper, fixture and double

A helper a second test file needs moves into the slice's `test/` or the package's in the same
change. A module mocked in several files is mocked by one shared double. A case table several
sides share lives in one module they all run:

- how the server responds to each request (SQL tests, routes, the page's fake server):
  `@copypaste/protocol/cases`;
- which channels a token admits (both realtime servers and Supabase's policies), and which
  channels each clip or free name has (the server's topics and the page's double):
  `@copypaste/protocol/topic-cases`;
- which uploads count toward the file limit (core and the SQL tests):
  `@copypaste/core/live-file-cases`.

Before writing a hand-written test of a server rule, search these tables and say which entry already
covers it, or that none does. When a shared case covers a hand-written test, its runner asserts
everything the hand-written test did (what was written, deleted, announced), and the hand-written
test is removed.

## Deterministic time and order

- **Pin time and randomness**: fake timers, `advance`, a fixed jitter. A retried write waits a
  jittered backoff, so advance past its longest wait. A test that fails one run in a hundred is a
  bug in the test or the code: find which before retrying.
- **Name every wait** by the constant that sets the delay (`TRACK_RETRY_MS`), a helper named for
  it (`pastTypingBroadcast`), or the event that ends it; never a bare number, nor a real sleep.
  A bare number outgrown by its delay turns "sent nothing" into a check of nothing. Assert an
  exact delay one step before it and at it.
- **Tests pass in any order.** Every run is shuffled; a failure prints its seed for
  `--sequence.seed`. Whatever a test opens that joins module or page state (an autosave's
  listeners, the leave guard, `clipInTab`) it closes, and the teardown checks it, as
  `autosave.test.ts` does. `TEST_DEFAULTS` (`tooling/vitest-config`) restores mocks, stubs and
  timers after every test, and each package's `test/setup.ts` the DOM; a suite's own hooks don't
  do it again (ESLint `no-restricted-syntax`), so each hook left does work of its own.

## Assert exactly

An exact count, the refusal's code, the constant's value: never `>=` on a count, a bare
`rejects.toThrow()` (name the error: `rejects.toMatchObject({ code })`), or
`expect(getBy…).toBeTruthy()` (the query already throws). ESLint refuses the last two. Every test
asserts, and a helper that asserts is named `expect…` or `assert…` (ESLint
`vitest/expect-expect`). In a test, take a value that may be missing through `defined`
(`@copypaste/vitest-config`), not a non-null `!`.

## Data, files and coverage

- Tests use their own data (`packages/server/src/test/clip-fixtures.ts`), not production limits,
  unless the limit is what they test. A cost made slow on purpose (PBKDF2's iterations) is paid
  only by the test of that cost.
- A test reads a file outside its own package only through `repoFile`
  (`@copypaste/vitest-config`), which fails unless turbo.json's test tasks hash that file;
  otherwise `pnpm check` passes from cache.
- Coverage may not fall: each package's `pnpm test:coverage` fails under the thresholds in its
  `vitest.config.mts`, which `KEEP_UNDER_COVERAGE` raises automatically as coverage rises; commit
  the change it writes. Never lower a threshold, except when code moves to another package: it
  takes its covered lines along, the package it left may set its own just under what it then
  reaches, and the commit says so. Packages that measure no coverage: `packages/copypaste`,
  `tooling/e2e`, `tooling/realtime-conformance` and `tooling/tsconfig`.
