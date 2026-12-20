// What every package's tests share: how each run isolates and orders its tests, how names two
// places share are spelled, how coverage thresholds rise, and helpers (`defined`, a doc's or any
// repository file's text, two works' fastest runs taken in turn, the timeouts code makes, the
// packages the workspace patches, a stopped date).
export { defined } from "./defined.ts";
export { NAME_CASE } from "./name-case.ts";
export { doc, docOneLine } from "./docs.ts";
export { fastestInTurn } from "./fastest.ts";
export { patchedDependencies, type PatchedDependency } from "./patched-dependencies.ts";
export { repoFile, ROOT } from "./repo-file.ts";
export { stopDate } from "./stop-date.ts";
export { recordTimeouts, type MadeTimeout } from "./timeouts.ts";

/**
 * The test options every package runs with. Each test starts from the real globals, environment
 * and timers, whatever an earlier one stubbed or faked, so a stub set in `beforeAll` or at a
 * file's top level would be undone before its tests. Each run takes another order, so a test
 * passes only on its own setup; a failing run prints its seed, which `--sequence.seed` runs
 * again. A package with a setup file of its own lists it after these `setupFiles`.
 */
export const TEST_DEFAULTS = {
  environment: "node",
  restoreMocks: true,
  unstubEnvs: true,
  unstubGlobals: true,
  // Mutable, as vitest's options take it.
  setupFiles: ["@copypaste/vitest-config/real-timers"] as string[],
  sequence: { shuffle: true },
} as const;

/**
 * The timeout of a test whose CPU-bound work takes under a second alone but several under the
 * full suite's parallel load, past vitest's 5 s default.
 */
export const HEAVY_TEST_TIMEOUT_MS = 30_000;

/**
 * A coverage threshold's `autoUpdate`: once a run's coverage passes a threshold, the threshold
 * is written into the config just under it (a tenth of a point, rounded down), so coverage may
 * never fall back. Commit the config it changes.
 */
export const KEEP_UNDER_COVERAGE = (coverage: number) => Math.floor(coverage * 10) / 10;
