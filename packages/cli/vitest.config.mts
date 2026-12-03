import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    ...TEST_DEFAULTS,
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,mts}"],
      // The process itself: run by the end-to-end tests (e2e/cli.spec.ts).
      exclude: ["src/**/*.test.ts", "src/test/**", "src/main.mts"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 99.5,
        branches: 98.2,
        functions: 100,
        lines: 100,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
