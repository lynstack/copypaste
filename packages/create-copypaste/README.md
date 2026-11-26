# @lynstack/create-copypaste

Writes a CopyPaste host: the Next.js app that mounts
[`@lynstack/copypaste`](../copypaste/README.md), the drivers it installs and the files its
runtime deploys with, from what it is made of.

## Use

```sh
npm create @lynstack/copypaste@latest      # or: pnpm create @lynstack/copypaste@latest
```

asks for a folder, then where the host runs (`--runtime vercel|node`), how it reaches its
database (`--db postgrest|postgres`), what carries live sync (`--realtime supabase|copypaste`)
and which package manager installs it (`--package-manager npm|pnpm`, the one running it first); a
flag answers its question (after `--` with npm), and `--yes` takes the first choice of every
question not answered
([Hosts](../../docs/architecture/hosts.md) explains each axis). It writes the host into a new or
empty folder, a project of its own that installs the published package at the generator's
version (`--copypaste <specifier>` names another, such as a packed tarball's `file:` path).

The host keeps nothing of the generator's: once written, its files are the person's own. An
upgrade raises `@lynstack/copypaste`; nothing writes a host's files again.

## How it is built

- `templates/` holds the files that are the same for every host that takes them, as real
  TypeScript with no placeholders: `framework/<name>` for every host of that framework, and
  `runtime/<name>`, `db/<name>`, `storage/<name>`, `realtime/<name>` for a choice that adds
  files. A path comes from one folder only; the generator refuses two.
- `src/generated/` writes the files that differ by what is chosen: package.json, the installed
  drivers (`server/drivers.ts`, `ui/realtime-clients.tsx`), `vercel.json`, the image's
  `Dockerfile` (a standalone host's installs with its package manager from its lockfile, beside
  a `.dockerignore` and a `.gitignore`; a workspace host's builds from the workspace's root), and
  its README.
- For a host outside the workspace on Node, `compose.yml` runs the app built from its Dockerfile,
  its daily cleanup, and on demand its migrations (`docker compose run --rm migrate`, with the
  postgres driver); one on our realtime server gets `realtime/`, its `compose.yml` running the
  server's image at the generator's version (`ghcr.io/lynstack/copypaste-realtime-node`) and its
  `.env.example`, which the root `compose.yml` includes. Every `.env.example` is written from
  `@copypaste/config/variables`.
- `project-root.ts` in every host finds the folder its dependencies install in (the nearest with a
  lockfile), which Next.js traces from and its standalone server sits below.
- `src/host-packages.ts` holds the version of each package a host installs, the workspace's
  catalog's where it holds one (a test compares them).

## In this repository

`apps/host-next` is the reference host: `src/reference-host.ts`
(`@lynstack/create-copypaste/reference-host`, this workspace's alone) describes it, every driver
in the workspace with the scripts and tools its tests need, and `pnpm generate:host` writes it
from the templates (`src/write-reference-host.mts`). Its test fails on any file that differs from
what the generator writes, so the templates are linted, typechecked and tested there.

`src/combinations.ts` (`@lynstack/create-copypaste/combinations`, this workspace's alone too)
lists the hosts the generator is known to write well and how far each is proven: `e2e`, the
end-to-end suites run on it (the reference host, and the same choices standalone on the packed
package, `pnpm test:e2e:published`); `build`, CI runs the packed generator's CLI with the flags
that name it (`combinationFlags`), as a person would, on the packed package, then installs,
typechecks and builds the host, applies its migrations to a Postgres in Docker, and checks its
Compose files (`pnpm test:combinations`).

The published package holds the CLI alone (`dist/create-copypaste.mjs`) and the templates.
