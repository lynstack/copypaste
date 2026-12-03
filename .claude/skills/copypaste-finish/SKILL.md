---
name: copypaste-finish
description: The steps that finish any change in the CopyPaste repository, from validation to commit to the report. Use this before every commit, before telling the owner a task is done, fixed or ready, and whenever asked to commit, wrap up, self-review or have a change reviewed in this repo. Covers which commands to run, the self-review checklist, when and how to get a fresh review of a risky change, resolving findings, the commit message, and stopping processes you started.
---

# Finishing a change in CopyPaste

A change is done when each step below has run and its result is in the report.

## 1. Validate

- Run what the root `AGENTS.md`'s "Commands" table lists for what you changed; `pnpm check`
  always.
- Prove each new or changed test by mutation, and note each mutation for the commit body
  (copypaste-testing).
- A UI change: see it in a real browser against the checklist in packages/react/AGENTS.md (light
  and dark, phone and desktop width).

## 2. Self-review the whole diff

Read `git diff` as a reviewer who didn't write it:

- **Scope**: it does what was asked and nothing more.
- **Proof**: each new or changed test was seen failing under its mutation.
- **Names and docs**: every name and doc the diff adds or changes still says everything the code
  does (root `AGENTS.md`, "Code Style"). So does every one it makes untrue without touching: the
  docs of each function whose behavior changed, of their callers, and of the templates, READMEs
  and other packages that state the same fact.
- **Renames and new cases**: `grep` every name you renamed or whose meaning changed, in the code,
  the comments and every `.md` file. When a type or category gains a case (a key kind, a source,
  an outcome), also `grep` the words that describe its old cases ("a passphrase", "this tab or
  device"): a doc that listed them no longer lists all.
- **No patch signs** (root `AGENTS.md`, "Fix the cause, the standard way").
- **One fact, one statement**: every statement of a changed fact still agrees across code,
  comments, `docs/` and the `AGENTS.md` files.

## 3. Fresh review, for risky changes

A change is risky when it touches authorization, encryption, the schema or a migration, the API
contract, Realtime channels or events, storage or cleanup, security headers, or spans several
slices.

Have an agent that has not seen the work review the diff. Give it the diff, the root `AGENTS.md`,
the scoped `AGENTS.md` of each folder the diff touches, and this file's criteria; not the
conversation and not your conclusions. Ask it to verify each finding, by running
code where it can, to review what the diff makes untrue outside itself (as in step 2), and to rate
each finding:

- **must-fix**: data loss, a security hole, a crash, a broken contract a user can reach;
- **should-fix**: reachable only by misuse, a test that would not catch its bug, or a name or doc
  a skimming reader would build a wrong assumption on;
- **nit**.

Its findings are claims: check each before acting on it.

## 4. Resolve every finding by its cause

Each finding is fixed, rejected with the reason, or reported to the owner as debt. When its class
was met before (in an earlier commit), the fix includes the mechanism or check that stops the
class, not only this case. Fixes that could break what the checks don't catch get another review
round of only the new diff; after three rounds, stop and report to the owner.

## 5. Commit

One logical change per commit, in Conventional Commits as the root `AGENTS.md`'s "Git" section
specifies. The body says why when it isn't obvious, and names each mutation run:

```
fix(server): respond to a retried write from its stored record

Mutated: packages/server/src/idempotency.ts, ran the write again instead of
returning the stored response; "responds to a retry from its stored record" failed.
```

## 6. Report

Stop every process you started (dev servers, `pnpm stack:up`, watchers) first. Then report to the
owner: what was checked and its result, what each review found and how it was resolved, what
mutations were run, and anything left undone or reported as debt.
