# @copypaste/vitest-config

The test defaults every package uses, and helpers its tests share.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

## Usage

```ts
import { TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

export default defineConfig({ test: { ...TEST_DEFAULTS, include: ["src/**/*.test.ts"] } });
```

`TEST_DEFAULTS` restores mocks, stubbed globals, environment variables and real timers after
every test, and shuffles the order on each run. A failing run prints its seed;
`--sequence.seed=<seed>` repeats it.

## Exports

| Export                          | Contents                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_DEFAULTS`                 | The options above                                                                                                                                       |
| `defined`                       | Returns a value, failing the test when it is `undefined`                                                                                                |
| `NAME_CASE`                     | Patterns for how shared names are spelled (`camel`, `kebab`, `snake`, `header`)                                                                         |
| `doc(path)`                     | The text of one documentation file under the repository root, e.g. `doc("docs/architecture/live-sync.md")`, so a test can check a number the docs state |
| `docOneLine(path)`              | The same, with every run of whitespace collapsed to one space                                                                                           |
| `fastestInTurn(work, baseline)` | The fastest of five runs of each, in ms, taken in turn, and what `work` returned: to compare two works' times under load                                |
| `patchedDependencies()`         | Each package pnpm-workspace.yaml patches, by name and version, which a package we publish builds in, as patched                                         |
| `repoFile(path)`                | Any file by its path from the repository root; throws unless turbo.json's test tasks list it among their inputs                                         |
| `recordTimeouts()`              | Records each `AbortSignal.timeout` made from then on, as a signal that never aborts, so a test checks the wait a request's `fetch` got                  |
| `recordSpans(run)` (`/tracing`) | Runs `run` with a real tracing SDK registered, and answers the spans that ended meanwhile, as a host's SDK would export them                            |
| `KEEP_UNDER_COVERAGE`           | A coverage threshold's `autoUpdate`: raises each threshold to just under the coverage reached                                                           |
| `/real-timers`                  | A setup file (in `TEST_DEFAULTS`) that puts real timers and the real clock back after every test                                                        |

A test that reads a file outside its own package reads it with `repoFile`, and the file (or a
glob holding it, and no file git ignores) goes into the `$TURBO_ROOT$/` inputs of turbo.json's
`test`, `test:coverage` and `check` tasks, alike: else a change to it lets `pnpm check` pass from
turbo's cache. A test fails on a glob that takes in an ignored file, whose changes would miss the
cache on every run.

`repo-docs.test.ts` keeps the Markdown guides honest: every repository path, root script
(`pnpm …`), commit scope and package subpath a tracked `.md` file names must exist, so a rename
that misses a guide fails `pnpm check`.
