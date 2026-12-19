# CopyPaste — Agent Instructions

A temporary online clipboard: paste text or files at `/clip#<any-name>`, open the link on another
device. Clips sync live, expire on their own, can burn after one read, and can be encrypted end
to end in the browser. The owner works on it with coding agents.

This repository holds what the project publishes (the npm packages and the realtime server's
image, README.md's [Packages](README.md#packages)) and the reference host that runs them:
`apps/host-next` and `apps/realtime-node`. A site on Vercel or a Node server lives in a
repository of its own, written by `@lynstack/create-copypaste`, which installs the published
package; self-hosting runs from a checkout of this one (`pnpm selfhost:up`,
docs/deploy/self-hosting.md). Nothing here deploys on its own.

This file says how an agent works here. What is true of the project (its design, conventions,
commands) is in `docs/`, which people read too, so references go one way: **from the agent guides
to `docs/`, and never back**. No doc, README, comment or error message names an `AGENTS.md`, a
`CLAUDE.md` or a skill, but the few files `MAY_NAME_A_GUIDE` lists, each with its reason
(`CONTRIBUTING.md` among them; `tooling/vitest-config/repo-docs.test.ts`); a fact one of them needs
goes in `docs/`, and the guide links to it.

## Before you start

1. Read the pages every change needs: [Overview](docs/architecture/overview.md), for the terms and
   the principles, and [Conventions](docs/conventions.md). `CLAUDE.md` loads both for Claude Code.
2. Read the page of the concern you change (below), and the `AGENTS.md` of the folder you change
   and of each folder above it.
3. At each step below, follow its workflow. Claude Code loads them as skills; any other agent
   reads the file.

| Step                                      | Workflow                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| Designing or changing a feature, any size | [copypaste-feature-design](.claude/skills/copypaste-feature-design/SKILL.md): the checklist |
| Writing, changing or reviewing a test     | [copypaste-testing](.claude/skills/copypaste-testing/SKILL.md): how tests prove behavior    |
| Investigating a bug or a failing test     | [copypaste-debugging](.claude/skills/copypaste-debugging/SKILL.md): reproduce, then cause   |
| Before a commit or reporting work done    | [copypaste-finish](.claude/skills/copypaste-finish/SKILL.md): validate, review, commit      |

Where each fact lives, so it is stated once:

| What you change or need                      | Read                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| Terms, the principles that hold everywhere   | [docs/architecture/overview.md](docs/architecture/overview.md)                   |
| Code, comments, names, files, logs, settings | [docs/conventions.md](docs/conventions.md)                                       |
| A screen: words, checklist, styling          | [docs/interface.md](docs/interface.md)                                           |
| The clip page: its model and test doubles    | [docs/architecture/clip-page.md](docs/architecture/clip-page.md)                 |
| A route of the API                           | [docs/architecture/api.md](docs/architecture/api.md)                             |
| The schema, a SQL function, a migration      | [docs/database.md](docs/database.md#working-on-the-schema)                       |
| The generator or the reference host          | [docs/development.md](docs/development.md#the-generated-host)                    |
| Local setup, commands, where code goes       | [docs/development.md](docs/development.md)                                       |
| A limit on an address or the site, abuse     | [docs/limits.md](docs/limits.md)                                                 |
| Commit messages, pull requests               | [CONTRIBUTING.md](CONTRIBUTING.md#commit-messages)                               |
| Changesets, versions, publishing             | [docs/releasing.md](docs/releasing.md)                                           |
| Anything else                                | The [docs index](docs/README.md), and each package's `README.md` for its exports |

A user-facing limit (for a user, an operator, a host) is stated in the `docs/` page of its
concern, beside the behavior. A guide that names a path, a root script, a commit scope or a
package subpath that doesn't exist fails `tooling/vitest-config/repo-docs.test.ts`.

## Boundaries

- ⚠️ **Ask the owner first**, proposing the full fix with the reason, and wait for approval: a new
  dependency or paid service; the database schema or anything run against a real deployment;
  deleting stored data; a release to npm; the security headers or CSP; the authorization rules;
  the encryption format; the Realtime channels or events; environment variables; the deployment
  region; any user-visible change to how clips expire, burn or are shared; and whether a change
  must stay compatible with an older page, server or stored data. Don't add a compatibility path
  by default, or keep one past its need.
- 🚫 **Never**:
  - Disable a check, weaken a test or add a lint exception to get past an obstacle: stop and
    report instead.
  - Log or expose a clip name, clip content or a secret.
  - Ship the Supabase secret key or any server secret to the browser.
  - Edit a migration a deployment may have applied (`RELEASED_MIGRATIONS`,
    docs/database.md).
  - Use a deprecated or pre-release API.
  - Break one of the [principles](docs/architecture/overview.md#principles): a change that needs to
    is a design change, asked first.

## Code

- Follow [Conventions](docs/conventions.md). Agents read a name, a signature and the first line of a
  doc, and build on what they promise, so a wrong one costs most here: when you change a function,
  re-read its doc and `grep` its name for every comment that mentions it, though the diff leaves
  their lines alone.
- When the docs, an `AGENTS.md`, a comment and the code state the same fact, change them together.
- A name already used outside the code (a cookie, a stored key, an event a tab open across a deploy
  speaks, a claim or hint in an applied migration) is renamed after release only after asking the
  owner whether the old one still needs handling.
- Look versions up, never recall them, and check the official documentation before using an API;
  for Next.js, the installed version's guides (References), which differ from older ones.

## Commands

Run `pnpm check` before every commit, and what
[What to run for a change](docs/development.md#what-to-run-for-a-change) lists for what you
changed. Use Node 26 (`nvm use`), without which `import/order` sorts differently from CI. The local
stacks are `pnpm stack:up supabase|standalone`, never the Supabase CLI's.

## Working Method

### Read before you rely

A name, a doc comment or a search excerpt is a claim about the code, not the code. Before you build
on a function or describe what it does (in docs, a comment, an estimate or an answer to the owner),
read the whole function, its guards and every caller: an excerpt can cut off the line that decides
it, and a name can read as a question while the call writes. A number states what it assumes. When a
claim leads to a task or a design decision, a test pins the behavior it rests on. When the code and
its name or doc disagree, fix the name or the doc in the same change.

A review or audit you report to the owner rates each finding by evidence: how it was checked (read
in full, run, measured, with its numbers and the size they hold at) or that it wasn't. An agent's
finding is a claim until you check it the same way. Before calling a design wrong, read the docs
that explain it: a cost the docs measured and chose is a trade-off to weigh, not a defect.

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

- One logical change per commit, its message as
  [Commit messages](CONTRIBUTING.md#commit-messages) says.
- The owner's work is committed to `main`, with no pull request; an outside contributor opens a
  pull request against `main`. CI (`.github/workflows/ci.yml`) runs on both, and must pass on each.
- A change someone who runs a site, embeds the app or uses the CLI would notice carries a
  changeset in its commit (docs/releasing.md, "Note a change").

## References

- Next.js docs for the installed version: `apps/host-next/node_modules/next/dist/docs/`.
- Class recipes: `packages/ui/node_modules/@lynstack/class-recipe/skills/class-recipe/SKILL.md`.
- Ark UI v6 migration: https://github.com/chakra-ui/ark/blob/v6/V6_MIGRATION_GUIDE.md.
- Feature-Sliced Design: https://fsd.how.
