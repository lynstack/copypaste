---
name: copypaste-debugging
description: How to investigate a bug, a failing or flaky test, a red CI job, or behavior the owner reports as wrong in the CopyPaste repository, from reproducing it to naming its cause, before any fix is written. Use this whenever something here doesn't work as expected, even if the owner only says "it's broken", asks "why does this happen", or pastes an error or a log: a test that fails locally, in CI or one run in a hundred, text lost or stale on the clip page, live sync silent after a tab sleeps, a route refusing what it shouldn't, an end-to-end spec timing out. Covers reproducing at the lowest layer, finding the cause by evidence instead of guesses, asking which shared mechanism should have caught it, searching for the same cause elsewhere, and when to stop and report.
---

# Debugging in CopyPaste

The fixes that came back here were made before their cause was known: a retry where a contract
was wrong, a wait where two pages raced, a guard in one feature while the same cause lived in
another. This workflow ends with a named cause and a test that fails on it; the fix then follows
the usual steps (copypaste-feature-design, copypaste-finish).

Write down, as you go, each hypothesis and what refuted or confirmed it: the report and the
commit body are made of them, and they keep you from testing one idea twice.

## 1. Reproduce it

Reproduce at the lowest layer that shows the bug, using the table in docs/development.md,
"Debugging". A unit or doubles test runs in seconds, the same way every time, and becomes the
regression test; an end-to-end run is slow and lets timing hide the cause.

- **A test fails now and then**: run it again with the seed its failure printed. A flaky test is
  a bug in the test or in the code: find which, never retry it until it passes.
- **Only a real browser shows it** (a tab put to sleep, a socket closed while frozen): find the
  order of events the browser produces, then replay that order on a fake below the browser, as
  `packages/realtime/src/supabase/client-wake.test.ts` replays Edge's late `close` on a fake
  socket. The real browser (docs/development.md, "A sleeping tab") confirms the order; the fake
  becomes the test.
- **CI fails, your machine doesn't**: read the failed job's log (`gh run view <id> --log-failed`)
  and run the same command on the same stack. Look first at what differs: the Node version
  (`nvm use`), a cached result (rerun the turbo task past its cache, as `pnpm test --force` or
  `pnpm test:coverage --force`; `pnpm check` hands its flags to Prettier), the stack, a changed
  lockfile, a build still listening from an earlier run (docs/development.md, "End-to-end
  tests").
- **The owner reports it**: restate it as steps, what was expected and what happened. Try the
  layers before asking; ask only for the step you can't infer.
- **It won't reproduce**: don't fix it by reading alone. Report what you tried at each layer and
  what evidence you have; a guessed fix hides the bug until it returns.

## 2. Find the cause by evidence

- Read the whole path the failure runs through: the function that decides, its guards and every
  caller (root `AGENTS.md`, "Read before you rely"). A name or an excerpt is a claim, and the line
  that decides is often just past it.
- Trace the change from where it is made to where it should show, hop by hop: for an edit seen
  on another device, the typing, the save and its response, the announcement, the channel, the
  receiving page. A symptom on one device often starts on another, and a bug that looks like live
  sync can be a save that never left; check each hop before you settle on one.
- Test one hypothesis at a time, each with an observation that would refute it. Order events on
  purpose instead of hoping for them: hold a request (`holdAt` a gate, `holdMarked` a save), lose
  a response (`world.loseNextAnswer = true`), move the clock (`advance`, `freezeDbClock`).
- For a regression, `git bisect run` with the failing test finds the commit; then read why that
  commit broke it, which bisect doesn't say.
- Don't change code to see whether the symptom goes away. A change that hides it with no named
  cause is a patch (root `AGENTS.md`, "Fix the cause, the standard way").
- A temporary print in a test is fine; in server code, never print a clip name, its content or a
  secret, and remove every print before the commit.

The cause is named when you can say which input or sequence of requests triggers it, which line
decides wrong, and why that line's assumption fails, and the reproduction fails exactly there.

## 3. Ask why nothing caught it

- **Which shared mechanism should have handled it?** The principles in
  docs/architecture/overview.md each name theirs: `ClipInTab` and its outbox, `sendUntilAnswered`
  with `Idempotency-Key`, `canDo` and `assertCan`, `keptBack`, a write's condition under the row
  lock. Either the code went around one (route it through), or none covers the case: a gap,
  closed by extending or extracting a mechanism in its own commit (copypaste-feature-design,
  step 2).
- **Where else is the same cause?** `grep` the pattern, the function's other callers, the other
  clip kinds and the other page of the tab. List each place; the fix covers them all, or the
  report names those it leaves.
- **Why didn't a test catch it?** If one should have, find which of the three causes made it
  hollow (copypaste-testing, "Prove each test by mutation") and fix that test too.

## 4. Hand it over to the fix

- Turn the reproduction into a test that fails for the cause, at the layer it was reproduced
  (copypaste-testing).
- A fix that changes behavior goes through copypaste-feature-design's sizing; then
  copypaste-finish.
- The commit body names the cause and how it was reproduced:

```
fix(react): keep a save sent before a language switch

The new page read the outbox before the old page's save was added to it, so the save
showed on neither page. Reproduced with openTab() and the old page's save held by holdMarked.
```

## When to stop and report

Stop and report to the owner, instead of trying further, when:

- three hypotheses in a row were refuted and you have no new lead;
- it doesn't reproduce at any layer;
- the cause is on the root `AGENTS.md`'s "Ask the owner first" list (the API contract, the schema,
  the Realtime channels or events, the encryption format, …): propose the fix there, don't work
  around it in the client;
- the cause is in a dependency: report it with the smallest reproduction you have.

The report says: the symptom; the reproduction (the command or test); the cause, or each
hypothesis tried and its evidence; the mechanism that should have caught it or the gap; the other
places with the same cause; and the fix you propose.
