import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Component tests opt into a DOM with `// @vitest-environment jsdom`.
    ...TEST_DEFAULTS,
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: [...TEST_DEFAULTS.setupFiles, "./test/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/testing/**"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 98.8,
        branches: 97.3,
        functions: 97.5,
        lines: 99.3,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
