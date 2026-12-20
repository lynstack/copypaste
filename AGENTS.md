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
3. Follow the workflow skill of the step you are at, with this project's facts in the
   [Workflow profile](#workflow-profile).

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
| Versions, publishing                         | [docs/releasing.md](docs/releasing.md)                                           |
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
  must stay compatible with an older page, server or stored data, as when it renames a name used
  outside the code (a cookie, a stored key, an event a tab open across a deploy speaks, a claim or
  hint in an applied migration). Don't add a compatibility path by default, or keep one past its
  need.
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

## Workflow profile

Facts about this project for the workflow skills (`plan-change`, `prove-tests`, `find-cause`,
`finish-change`), which hold the method. They are installed on the machine, not in this repository:
`npx skills add lynstack/agent-skills --global`. Without them, this section still applies. A change
that makes a line here untrue updates it.

- **Checks**: `pnpm check` before every commit, on Node 26 (`nvm use`), without which `import/order`
  sorts differently from CI. Also, by what changed:
  [What to run for a change](docs/development.md#what-to-run-for-a-change). The local stacks are
  `pnpm stack:up supabase|standalone`, never the Supabase CLI's.
- **Ask first**: [Boundaries](#boundaries), which also says what is never done.
- **Risky changes**: authorization; encryption; the schema or a migration; the API contract; Realtime
  channels or events; anything a device keeps past one request (a grant, a token, a link, a key);
  storage or cleanup; security headers; a change across several slices. The design is reviewed
  before it is built, against each state change and concurrency case of
  [Design cases](docs/design-cases.md), and the code before the commit. After three rounds of
  review, stop and report to the owner.
- **Cases**: [Design cases](docs/design-cases.md), whose first table says which apply.
- **Shared mechanisms**: each of the [principles](docs/architecture/overview.md#principles) names
  its own.
- **Tests**: [Writing a test](docs/development.md#writing-a-test). Mutation:
  `pnpm test:mutation --base HEAD` for uncommitted work, `--base main` on a branch of local `main`.
- **Reproducing**: the table in [Debugging](docs/development.md#debugging), lowest layer first.
- **Seeing it**: `pnpm dev`, in a real browser, against the
  [interface checklist](docs/interface.md#checklist). A screen the owner approved a drawing of is
  compared with it side by side, part by part.
- **Commits**: [Commit messages](CONTRIBUTING.md#commit-messages). The body names a bug's cause and
  how it was reproduced, and what the mutation run showed. A change that someone who runs a site,
  embeds the app or uses the CLI would notice carries a
  [changeset](docs/releasing.md#note-a-change). The owner's work is committed to `main`, with no pull
  request; an outside contributor opens one against `main`. CI must pass on both.

## Working method

What this project asks beyond the skills.

- **Read before you rely.** Before you build on a function, or describe it in docs, a comment, an
  estimate or an answer to the owner, read all of it, its guards and every caller. When a claim leads
  to a task or a design decision, a test pins the behavior it rests on.
- **Look it up.** Never recall a version, and check the official documentation before using an API;
  for Next.js, the installed version's guides ([References](#references)), which differ from older
  ones.
- **The second user of a mechanism extracts it**, with its tests, in a commit of its own, before
  building on it. Encryption, then burn-after-read, then the expiry each tracked their own lost
  writes here, and broke the same way. A commit body saying "as X does" with no shared call is the
  warning sign.
- **A rule names what keeps it**: a shared module, a type, a SQL function, a lint rule or a test. One
  nothing can keep yet goes in [Design cases](docs/design-cases.md).
- **Fix the cause where it sits, the way the platform and established apps do.** A change's size, or
  what it touches, is never a reason to recommend a narrower one. When the cause is in the API
  contract, a Realtime event, the schema or a SQL function, propose changing that, rather than a
  client workaround or a cost the user pays in requests. Compare options by how they hold up over
  time, and don't restore an earlier approach that brings back the problem it fixed.
- **Rate each finding you report by its evidence**: read in full, run, measured (with the numbers and
  the size they hold at), or not checked. An agent's finding is a claim until you check it the same
  way. Before calling a design wrong, read the docs that explain it: a cost they measured and chose
  is a trade-off, not a defect.
- **Worktrees**: branch from the local branch the work belongs on, never its `origin/` copy, which can
  be behind. Merge each back before starting the next that touches the same files, then remove it.
  Moved or split code passes its tests unchanged before anything else changes.

## References

- Next.js docs for the installed version: `apps/host-next/node_modules/next/dist/docs/`.
- Class recipes: `packages/ui/node_modules/@lynstack/class-recipe/skills/class-recipe/SKILL.md`.
- Ark UI v6 migration: https://github.com/chakra-ui/ark/blob/v6/website/src/content/pages/overview/upgrade-guide.mdx.
- Feature-Sliced Design: https://fsd.how.
