import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    ...TEST_DEFAULTS,
    include: ["*.test.mts"],
    coverage: {
      provider: "v8",
      include: ["*.mts"],
      exclude: ["*.test.mts", "vitest.config.mts"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 24.6,
        branches: 4.9,
        functions: 30.5,
        lines: 23.7,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
