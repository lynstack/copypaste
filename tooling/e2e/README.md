# @copypaste/e2e

What every end-to-end suite shares: the site the tests run against, and the steps they take on a
clip's page.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

## Exports

| Import                     | Contents                                                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@copypaste/e2e/servers`   | `e2eSite(port)`: Playwright `webServer` entries for the host's production build on the stack `E2E_STACK` names, plus the realtime server when that stack uses it; `HOST_START`, the command that serves that build, of the host `E2E_HOST` names |
| `@copypaste/e2e/clip-page` | Page steps: type in the editor, encrypt, attach a file, open a second device                                                                                                                                                                     |

## Notes

- `E2E_HOST=published` (`pnpm test:e2e:published`) builds and serves the host the generator
  writes for apps/host-next's choices, outside the workspace, on `@lynstack/copypaste`'s packed
  tarball, through
  `pnpm --filter @copypaste/e2e published-host build|start` (`src/published-host.mts`).

- Each app keeps its own `playwright.config.ts` and specs (`apps/host-next/e2e`,
  `packages/cli/e2e`), each on its own port. `pnpm test:e2e` at the root runs them one after
  another.

## See also

- [Development](../../docs/development.md#end-to-end-tests)
