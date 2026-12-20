# Contributing

Thanks for your interest in CopyPaste. Bug reports, fixes, docs and ideas are all welcome.

## Before you start

- **Bugs**: open an issue with the steps to reproduce, what you expected, and what happened.
  Never paste a real clip's URL: the URL is the key to the clip.
- **Security issues**: report them privately, as [SECURITY.md](SECURITY.md) explains.
- **Larger changes**: open an issue first to agree on the approach. Some areas need the
  maintainer's agreement before any code: the database schema, authorization, the encryption
  format, live-sync channels and events, security headers, environment variables, new
  dependencies, and anything that changes how clips expire, burn or are shared.

## Set up

Fork the repository, clone your fork, and work on a branch of your own. You need Node 26
(`nvm use` picks it from `.nvmrc`; another version sorts imports differently from CI), pnpm and
Docker. [Development](docs/development.md#first-run) has the four commands that start the app,
and every other command.

`pnpm check`, which CI runs, needs no Docker; the end-to-end and database tests do.

## Make a change

New to the code? [A first change](docs/first-change.md) follows one save through it and says
where each kind of change starts.

Read the [principles](docs/architecture/overview.md#principles) the design rests on and the
[conventions](docs/conventions.md) first, then the page of what you change:
[Interface](docs/interface.md) for a screen, [Database](docs/database.md#working-on-the-schema) for
the schema, and the rest from the [docs index](docs/README.md). A coding agent starts from
[AGENTS.md](AGENTS.md), which points to the same pages. The rules most often missed:

- **Tests.** Every behavior has a test that fails when the behavior breaks. Prove it:
  `pnpm test:mutation --base main` breaks each line you changed and reports the ones no test
  noticed ([Mutation testing](docs/development.md#mutation-testing)); for SQL or an end-to-end
  test, break the line the test guards yourself, watch the test fail, restore the line. A bug
  fix starts with a test that reproduces the bug.
- **One source per fact.** Limits, refusals and rules live in one place that everything imports.
  If the docs state a number, a test checks it against the code.
- **Words.** Every word a person sees comes from the catalogs in
  `packages/react/src/shared/i18n/messages`, in both English and Vietnamese.
- **UI.** Check a UI change in a real browser, at phone and desktop width, in light and dark.
- **Docs.** Update the docs in the same change as the behavior they describe.
- **Changelog.** A change a user or a host would notice comes with a changeset: run
  `pnpm changeset` ([Note a change](docs/releasing.md#note-a-change)).

## Check it

```sh
pnpm check
```

This runs lint, the architecture lint, unused-code checks, typecheck, formatting and the tests
with coverage. Also run what
[What to run for a change](docs/development.md#what-to-run-for-a-change) lists for the parts your
change touches: the build, the database tests, the end-to-end tests and the others CI runs.

## Submit it

- One logical change per commit, its message in
  [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): subject`,
  such as "fix(react): sync clips larger than one Realtime message" ([below](#commit-messages)).
- Open the pull request against `main`. Say what you changed, why, and how you checked it,
  including what the mutation run reported.
- CI must pass.

### Commit messages

- The type is one of `feat`, `fix`, `docs`, `style` (formatting alone), `test`, `refactor`, `perf`,
  `build`, `ci`, `chore`.
- The scope is the name of the folder the change touches under `apps/`, `packages/` or `tooling/`,
  or `infra` for `infra/`, left out when it spans several: `fix(react)`, `fix(host-next)`,
  `test(realtime-conformance)`, `refactor(create-copypaste)`, `chore(infra)`. `realtime` is
  `packages/realtime`, the realtime server `realtime-node`.
- The subject is lowercase, imperative, with no trailing period.
- A change that breaks a published package's API marks it with `!` and a `BREAKING CHANGE:` footer.
- The body says why when it is not obvious, and how the change was proven.
- A commit that changes more than about 40 files or 1,500 lines outside generated files is split, or
  says in a line why it can't be (a rename every caller follows).
- Never commit `.env` or any secret.

## License and conduct

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
This project follows a [code of conduct](CODE_OF_CONDUCT.md).
