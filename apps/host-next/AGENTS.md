<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## This host's files

Scoped to `apps/host-next`. The root `AGENTS.md` applies too, and wins where a block above says
otherwise.

- The generator writes this host's files, except its tests and their tools, `app/(host)/` and its
  guides. Change a generated file where the generator takes it from
  (`packages/create-copypaste/templates/`, or `packages/create-copypaste/src/generated/` for a
  file that differs by what a host is made of), then run `pnpm generate:host` and commit what it
  writes; never edit the copy here
  ([The generated host](../../docs/development.md#the-generated-host)).
- When `next dev` writes or changes a block above, commit it on its own, never mixed into other
  work: one logical change per commit.
- An upgrade reminder from Next.js is not a request to upgrade. Upgrade only when the owner asks,
  by hand and to a release at least a day old
  ([Dependencies](../../docs/conventions.md#dependencies)).
