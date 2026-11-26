# Host Generator — Agent Instructions

Scoped to `packages/create-copypaste`. The root `AGENTS.md` applies too.

- **A host is written from here, and `apps/host-next` is one.** `templates/` holds the files that
  are the same for every host that takes them (`framework/<name>`, and a folder per choice that
  adds files), as real TypeScript with no placeholders; `src/generated/` writes the files that
  differ by what is chosen (package.json, the installed drivers, `vercel.json`, the Dockerfile,
  Compose, `.env.example`, the README). A path comes from one folder only; the generator refuses
  two.
- **The reference host is `REFERENCE_HOST`** (`src/reference-host.ts`): every driver, in this
  workspace, with the scripts and tools its tests need. After a change to `templates/`,
  `src/generated/` or `REFERENCE_HOST`, run `pnpm generate:host`, which writes `apps/host-next`
  again, and commit what it writes. `apps/host-next/test/generated-host.test.ts` fails on a host
  file that differs from what the generator writes, and on one neither generated nor the host's
  own (its tests and their tools, the pages in `app/(host)`, its guides): fix the template or the
  code that writes it, never the host's copy or the test. So the templates are linted,
  typechecked and tested in `apps/host-next`.
- **The versions a host installs** live in `src/host-packages.ts`, the workspace catalog's where
  it holds one (`host-packages.test.ts` compares them): update them there.
- **Each combination the generator is known to write well is an entry of `COMBINATIONS`**
  (`src/combinations.ts`), with how far it is proven: `e2e` (the end-to-end suites run on it) or
  `build` (`pnpm test:combinations` generates it with the packed CLI, as a person would, then
  installs, typechecks, builds and migrates it and checks its Compose files). A change to what a
  host is made of runs `pnpm test:combinations`, and `pnpm test:e2e:published` when the
  reference host's choices are touched (`tooling/e2e`).
- **A host keeps nothing of the generator's**: once written, its files are its owner's, and
  nothing writes them again. A change here never assumes an existing host follows it; an upgrade
  raises `@lynstack/copypaste` alone.
- **Every `.env.example`** is written from `@copypaste/config/variables`: a new variable goes
  there (root "Git"), never into a template.
