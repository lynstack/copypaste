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

Follow [Development](docs/development.md): Node 26, pnpm and Docker, then:

```sh
pnpm install
pnpm stack:up supabase
pnpm stack:env supabase > apps/host-next/.env.local
pnpm dev
```

## Make a change

Read [AGENTS.md](AGENTS.md) first. It holds the rules the code follows, for people and coding
agents alike, and lists the scoped rules of each folder that has them (an `AGENTS.md` in the
folder you change, such as `packages/db/AGENTS.md`). The ones most often missed:

- **Tests.** Every behavior has a test that fails when the behavior breaks. Prove it: break the
  line the test guards, watch the test fail, restore the line. A bug fix starts with a test that
  reproduces the bug.
- **One source per fact.** Limits, refusals and rules live in one place that everything imports.
  If the docs state a number, a test checks it against the code.
- **Words.** Every word a person sees comes from the catalogs in
  `packages/react/src/shared/i18n/messages`, in both English and Vietnamese.
- **UI.** Check a UI change in a real browser, at phone and desktop width, in light and dark.
- **Docs.** Update the docs in the same change as the behavior they describe.

## Check it

```sh
pnpm check
```

This runs lint, the architecture lint, unused-code checks, typecheck, formatting and the tests
with coverage. Also run what [AGENTS.md's Commands](AGENTS.md#commands) lists for the parts your
change touches: the build, the database tests, the end-to-end tests and the others CI runs.

## Submit it

- One logical change per commit, its message in
  [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): subject`,
  such as "fix(react): sync clips larger than one Realtime message", its type and scope as
  [AGENTS.md's Git](AGENTS.md#git) lists them. Use the body to say why.
- Open the pull request against `main`. Say what you changed, why, and how you checked it,
  including which tests you saw fail when you broke the code they guard.
- CI must pass.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
This project follows a [code of conduct](CODE_OF_CONDUCT.md).
