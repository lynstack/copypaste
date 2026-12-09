# Releasing

This page is for whoever makes a release: how a change is noted for the changelogs, how the
version is chosen, and how a tag publishes it. The owner decides when one is made.

## What is published

A release is one version of four things, published together even when some didn't change:
`@lynstack/copypaste`, `@lynstack/copypaste-cli` and `@lynstack/create-copypaste` on npm, and
the realtime server's image, `ghcr.io/lynstack/copypaste-realtime-node`. The generator writes its
own version into a host, for the package and the image alike, so each must exist at it.

The `@copypaste/*` packages are private and have no version. A host installs `@lynstack/copypaste`, which holds no
code of its own: each file in its `src/` re-exports one of the private packages' subpaths under
the same path.

- **The build.** `pnpm --filter @lynstack/copypaste build` (tsdown) builds every subpath into
  the package's `dist/`. Each module is built at its own path, so its `"use client"` stays. The
  React Compiler runs on the modules marked `"use client"` alone: the others may render as
  server components, which it would break.
- **Two sets of exports.** In the workspace the package's `exports` point at `src/`, so
  `apps/host-next` runs on the sources with no build. `publishConfig.exports`, which tsdown
  writes beside them, point at `dist/`.
- **No `devDependencies` in the pack.** pnpm packs every package without them (`beforePacking`
  in `.pnpmfile.cjs`). No one who installs the package needs them, and they name the private
  packages, which npm doesn't hold.
- **Dependencies.** The package's dependencies are the private packages' npm dependencies and
  peers. The exception is `BUILT_IN_NPM` (`@copypaste/tsdown-config`): the packages the
  workspace patches, and their importer. Both published packages, `@lynstack/copypaste` and the
  CLI, build those in with their licenses, since a patch applies only in this workspace.
- **What checks it.** tsdown fails on any other npm package it would build in.
  `apps/host-next/test/published-package.test.ts` fails on any other difference between the
  package and what it should publish.

## Note a change

A change that someone who runs a site, embeds the app or uses the CLI would notice comes with a
changeset, in the same commit: a Markdown file in `.changeset/`, under any name, which
`pnpm changeset` writes by asking, or you write yourself.

```md
---
"@lynstack/copypaste": minor
---

Files go up in chunks, so a lost connection resumes an upload.

Update your host: run `pnpm db:migrate` before you deploy.
```

- Name the published packages the change reaches, never a private one: a fix in
  `@copypaste/react` is one of `@lynstack/copypaste`. The realtime server's are noted there too.
- Write it for the person who updates, not from the commit: what they notice, then what they must
  do. A generated host isn't written again, so a change to the generator's files says what to
  change in a host that exists.
- A refactor, a test or a guide needs none.

Until 1.0.0, the version moves by:

| The change                                                                                                              | Bump                                      |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| A fix, with nothing for a host to do                                                                                    | `patch`                                   |
| A feature, or a new migration                                                                                           | `minor`                                   |
| A break: a subpath, a setting, the API or the realtime protocol, a CLI command or its output, a file a host must change | `minor`, its text starting `**Breaking**` |

`major` makes the version 1.0.0: the owner's decision, not a change's.

## Make a release

1. On `main`, with CI green, run `pnpm release:version`. It deletes the changesets, moves the
   three packages to the next version, writes each one's `CHANGELOG.md`, and adds every new
   migration to `packages/db/src/released-migrations.json`: from here on none of them is edited
   ([Database](database.md#working-on-the-schema)).
2. Read the changelogs as a person updating would, and edit them. Run `pnpm check`, and commit
   as `chore: release 0.2.0`.
3. Push the commit, then its tag:

   ```sh
   git tag v0.2.0
   git push origin main v0.2.0
   ```

The tag runs `.github/workflows/release.yml`, which, in this order:

1. refuses a commit `main` doesn't hold;
2. runs all of CI on it, and packs the three packages (`pnpm release:pack`), refusing a tag that
   isn't their version, a changelog without it, and a migration not listed as released;
3. builds the image, runs the protocol's conformance suite against it
   (`.github/actions/realtime-image`), and pushes that same image;
4. publishes the packages to npm, `@lynstack/create-copypaste` last, so a host it writes always
   finds its package and image;
5. creates the GitHub release, its notes the three changelogs' entries.

A run that fails partway is run again from GitHub: what is published already is left out. A
published version never changes and its tag never moves: fix a broken release with the next patch.

## The first release

npm lets a package trust a workflow only once the package exists, so the first version is
published by hand, from the files the workflow packed:

1. Make the repository public. npm records where a package was built (provenance) only from a
   public one, and the packages' pages link to it.
2. Make the release as above. The image is published; the `npm` job fails, as npm doesn't know the
   workflow.
3. Download the run's `release` artifact, and in its folder, signed in to npm (`npm login`), run
   `npm publish ./<tarball>` for each line of `packages.txt`, in order. These tarballs are
   packed by pnpm. Never run `npm publish` in a package's own folder: it ships the `src/` exports.
4. Run the failed jobs again: npm has every package, so the GitHub release is created.
5. In the organization's packages on GitHub, make the image public: a new one is private.
6. Before the next release, in each package's settings on npmjs.com, add a trusted publisher:
   GitHub Actions, the repository `lynstack/copypaste`, the workflow `release.yml`. It expires
   unless it publishes within 2 days, so add it just before pushing the tag.
