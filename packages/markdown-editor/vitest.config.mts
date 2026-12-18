import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests that draw an editor opt into a DOM with `// @vitest-environment jsdom`.
    ...TEST_DEFAULTS,
    include: ["src/**/*.test.ts"],
    setupFiles: [...TEST_DEFAULTS.setupFiles, "./test/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 99.7,
        branches: 96.9,
        functions: 100,
        lines: 100,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
