# @copypaste/tsdown-config

What the packages we publish to npm (the README's [Packages](../../README.md#packages)) build in
from npm, and how, for their `tsdown.config` files.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

## Exports

| Export                      | Contents                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------- |
| `BUILT_IN_NPM`              | The npm packages built in rather than depended on: each one pnpm-workspace.yaml patches, and its importer |
| `ES_MODULES_FIRST`          | Rolldown's input options that take a package's ES module build over its CommonJS one                      |
| `builtInLicenses(from, to)` | tsdown `copy` entries putting each built-in package's license file in `to/<its name>/`                    |

A patch in `patches/` applies only inside this workspace: a host installing a patched package from
npm gets it unpatched. So a package we publish builds the patched copy in, and its tests check it
did (`packages/cli/src/bundle-deps.test.ts`, `apps/host-next/test/published-package.test.ts`).
