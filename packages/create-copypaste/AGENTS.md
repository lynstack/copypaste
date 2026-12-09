# Host Generator — Agent Instructions

Scoped to `packages/create-copypaste`. The root `AGENTS.md` applies too. Read
[The generated host](../../docs/development.md#the-generated-host) before you change a template, what
writes a host's files, or `REFERENCE_HOST`.

- When `apps/host-next/test/generated-host.test.ts` fails, fix the template or the code that writes
  the file, never the host's copy or the test; then run `pnpm generate:host` and commit what it
  writes.
