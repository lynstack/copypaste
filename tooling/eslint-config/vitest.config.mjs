import { defineConfig } from "vitest/config";

/** @copypaste/vitest-config's KEEP_UNDER_COVERAGE, which this package can't import: it lints it. */
const KEEP_UNDER_COVERAGE = (coverage) => Math.floor(coverage * 10) / 10;

// Not @copypaste/vitest-config's defaults, which lint with this package: these tests stub nothing.
export default defineConfig({
  test: {
    include: ["*.test.mjs"],
    sequence: { shuffle: true },
    // @copypaste/vitest-config's HEAVY_TEST_TIMEOUT_MS, which this package can't import either:
    // a typed lint takes under a second alone and past vitest's 5 s under the full suite's load.
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["*.mjs"],
      exclude: ["*.test.mjs", "vitest.config.mjs", "eslint.config.mjs", "lint-fixtures/**"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 100,
        branches: 95.7,
        functions: 100,
        lines: 100,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
