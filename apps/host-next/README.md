# host-next

The CopyPaste site's reference host, which this repository develops and tests the app on: a thin
Next.js app that reads its settings from its `.env.local` (`.env` for its image) and mounts the
pages, layout, proxy and API of [`@lynstack/copypaste`](../../packages/copypaste), with every driver
installed, so it runs on either local stack.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

Every file here but its tests and their tools, `app/(host)/` and its guides is written by
[`@lynstack/create-copypaste`](../../packages/create-copypaste) from its templates: change those,
then run `pnpm generate:host`. A test fails on a file here that differs from what the generator
writes ([Hosts](../../docs/architecture/hosts.md#a-host-is-generated)).

## Usage

From the repository's root, on a local stack:

```sh
pnpm stack:up supabase
pnpm stack:env supabase > apps/host-next/.env.local
pnpm dev                                              # http://localhost:27100
```

A site of your own is a project the generator writes, not this one
([Deploy to Vercel](../../docs/deploy/vercel.md), [Node server](../../docs/deploy/node-server.md)).

## Commands

From the repository's root:

| Command                     | What it does                                                                     |
| --------------------------- | -------------------------------------------------------------------------------- |
| `pnpm dev`                  | Dev server on http://localhost:27100                                             |
| `pnpm build` / `pnpm start` | Production build, and serving it                                                 |
| `pnpm check`                | Lint, architecture lint, unused code, typecheck, formatting, tests with coverage |
| `pnpm test:e2e`             | Browser tests on the local Supabase stack                                        |
| `pnpm test:e2e:standalone`  | The same on the standalone stack                                                 |
| `pnpm test:e2e:base-path`   | The same, with the app mounted under `/paste`                                    |
| `pnpm test:storage`         | The storage driver contract against a real store                                 |
| `pnpm docker:up`            | Its image and daily cleanup, on `.env`                                           |

## Layout

[Development](../../docs/development.md#how-the-code-is-organized) maps where each kind of code
goes, in this host and in the packages it runs.

## See also

- [Configuration](../../docs/configuration.md)
- [Self-hosting](../../docs/deploy/self-hosting.md), which runs this host's image
- [Development](../../docs/development.md)
