import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    ...TEST_DEFAULTS,
    include: ["src/**/*.test.ts", "test-site/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/test/**"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 100,
        branches: 99.1,
        functions: 100,
        lines: 100,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
