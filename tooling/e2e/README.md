# @copypaste/e2e

What every end-to-end suite shares: the site the tests run against, and the steps they take on a
clip's page.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

## Exports

| Import                     | Contents                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `@copypaste/e2e/servers`   | `e2eSite(port)`, the site a suite runs against; `HOST_START`, the command that serves its build                                    |
| `@copypaste/e2e/clip-page` | Page steps: type in the editor, encrypt, attach a file, open a second device                                                       |
| `@copypaste/e2e/test`      | `test` and `expect`, as every spec imports them: Playwright's, with every browser context a test opened itself closed once it ends |

`@copypaste/e2e/servers` in full:

- `e2eSite(port)` gives Playwright's `webServer` entries: the host's production build on the
  stack `E2E_STACK` names, plus the realtime server when that stack uses it.
- `HOST_START` is the command that serves that build, for the host `E2E_HOST` names.

## Notes

- `pnpm screenshots` takes the app's screenshots again into `docs/images`, each scene in
  light and dark (`screenshots/readme.spec.ts`), on the same build and stack as the suites. Run it
  after a change to a screen they show.

- `E2E_HOST=published` (`pnpm test:e2e:published`) builds and serves the host the generator
  writes for apps/host-next's choices, outside the workspace, on `@lynstack/copypaste`'s packed
  tarball, through
  `pnpm --filter @copypaste/e2e published-host build|start` (`src/published-host.mts`).

- Each app keeps its own `playwright.config.ts` and specs (`apps/host-next/e2e`,
  `packages/cli/e2e`), each on its own port. `pnpm test:e2e` at the root runs them one after
  another.

## See also

- [Development](../../docs/development.md#end-to-end-tests)
