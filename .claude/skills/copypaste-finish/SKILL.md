---
name: copypaste-finish
description: The steps that finish any change in the CopyPaste repository, from validation to commit to the report. Use this before every commit, before telling the owner a task is done, fixed or ready, and whenever asked to commit, wrap up, self-review or have a change reviewed in this repo. Covers sizing the change to the steps it needs, which commands to run, the self-review checklist, when and how to get a fresh review of a risky change, resolving findings, the commit message, and stopping processes you started.
---

# Finishing a change in CopyPaste

A change is done when each step its kind needs (step 0) has run and its result is in the report.

## 0. Size the change

Find the row of what the diff changes. A diff that spans rows takes the heaviest row it touches
(the lowest one below), and the report names the row taken. `pnpm check` runs for every row, and
commit (step 5) and report (step 6) always run.

| The diff changes only…                                       | Mutation (1)           | Browser (1) | Self-review items (2)                        | Fresh review (3) |
| ------------------------------------------------------------ | ---------------------- | ----------- | -------------------------------------------- | ---------------- |
| docs, `.md` files or comments                                | —                      | —           | Renames and new cases; One fact              | —                |
| tooling, config or CI                                        | by hand, for each test | —           | Scope; Renames and new cases; One fact       | —                |
| code moved or split, its tests passing unchanged             | —                      | —           | Scope; Names and docs; Renames and new cases | —                |
| words or layout on a screen                                  | —                      | yes         | all                                          | —                |
| behavior: source, SQL, a test or double, a route, a contract | yes                    | for a UI    | all                                          | when risky       |

"—" means the step has nothing to check for that row, not that it may be skipped when it does: a
comment that changes what a doc promises takes **Names and docs** too, and any row a user, a host
or a CLI user would notice takes **Changelog**. Step 1's commands from docs/development.md, "What
to run for a change", apply to every row.

## 1. Validate

- Run what docs/development.md, "What to run for a change", lists for what you changed; `pnpm check`
  always.
- Where step 0 asks, prove each new or changed test by mutation: `pnpm test:mutation` for
  TypeScript source, by hand for what it doesn't mutate (copypaste-testing, "Prove each test by
  mutation").
- Where step 0 asks, see a UI change in a real browser against the checklist in
  docs/interface.md (light and dark, phone and desktop width).

## 2. Self-review the whole diff

Read `git diff` as a reviewer who didn't write it, through the items step 0 names:

- **Scope**: it does what was asked and nothing more, and is one logical change. More than about
  40 files or 1,500 lines outside generated files is split (copypaste-feature-design, step 4).
- **Proof**: no mutant of the changed lines survives unexplained, and each test of what Stryker
  doesn't mutate was seen failing.
- **Names and docs**: every name and doc the diff adds or changes still says everything the code
  does (docs/conventions.md). So does every one it makes untrue without touching: the
  docs of each function whose behavior changed, of their callers, and of the templates, READMEs
  and other packages that state the same fact.
- **What a reader assumes**: for each function the diff adds or changes, read only its name, its
  signature and its doc's first line, and say what a caller would assume. Where the body does
  more (writes, deletes, sends, throws) or less, rename it or change its signature; a longer doc
  doesn't fix it. A word the diff adds for a status, a state or a kind means what it means
  everywhere else in the code (`grep` it), or it is another word.
- **Renames and new cases**: `grep` every name you renamed or whose meaning changed, in the code,
  the comments and every `.md` file. When a type or category gains a case (a key kind, a source,
  an outcome), also `grep` the words that describe its old cases ("a passphrase", "this tab or
  device"): a doc that listed them no longer lists all.
- **Changelog**: a change a user or a host would notice has its changeset, saying what they must
  do (docs/releasing.md, "Note a change").
- **No patch signs** (root `AGENTS.md`, "Fix the cause, the standard way").
- **One fact, one statement**: every statement of a changed fact still agrees across code,
  comments, `docs/` and the `AGENTS.md` files.

## 3. Fresh review, for risky changes

A change is risky when it touches authorization, encryption, the schema or a migration, the API
contract, Realtime channels or events, anything a device keeps past one request (a grant, a
token, a link, a key), storage or cleanup, security headers, or spans several slices. Its design
was reviewed before it was built (copypaste-feature-design, step 3); this review is of the code.

Have an agent that has not seen the work review the diff. Give it the diff, the root `AGENTS.md`,
docs/conventions.md, docs/architecture/overview.md, the docs page of the concern,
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

One logical change per commit, in Conventional Commits as CONTRIBUTING.md, "Commit messages",
specifies. The body says why the change was needed and what a reader of the diff couldn't tell
from it, then how it was proven, in a line or two. It doesn't list what the diff shows, nor
repeat the subject as its first line; past about 30 lines it is describing more than one change.

```
fix(server): respond to a retried write from its stored record

A retry after a lost response ran the write again, so a link was given twice.

Mutation: pnpm test:mutation --base HEAD killed every mutant of idempotency.ts.
```

## 6. Report

Stop every process you started (dev servers, `pnpm stack:up`, watchers) first. Then report to the
owner: what was checked and its result, what each review found and how it was resolved, which
mutants survived and why, and anything left undone or reported as debt.
