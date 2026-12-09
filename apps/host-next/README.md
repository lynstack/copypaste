# host-next

The CopyPaste site's reference host, which this repository develops and tests the app on: a thin
Next.js app that reads its settings from its `.env.local` (`.env` for its image) and mounts the
pages, layout, proxy and API of [`@lynstack/copypaste`](../../packages/copypaste), with every driver
installed, so it runs on either local stack.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

The generator, [`@lynstack/create-copypaste`](../../packages/create-copypaste), writes every
file here from its templates, except the host's tests and their tools, `app/(host)/` and its
guides. To change a generated file, change the templates, then run `pnpm generate:host`. A test
fails on a file here that differs from what the generator writes
([Hosts](../../docs/architecture/hosts.md#a-host-is-generated)).

## Usage

Run it from the repository's root, on a local stack:
[First run](../../docs/development.md#first-run) has the setup, and
[Commands](../../docs/development.md#commands) every command.

A site of your own is a project the generator writes, not this one
([Deploy to Vercel](../../docs/deploy/vercel.md), [Node server](../../docs/deploy/node-server.md)).

## Layout

[Development](../../docs/development.md#how-the-code-is-organized) maps where each kind of code
goes, in this host and in the packages it runs.

## See also

- [Configuration](../../docs/configuration.md)
- [Self-hosting](../../docs/deploy/self-hosting.md), which runs this host's image
- [Development](../../docs/development.md)
