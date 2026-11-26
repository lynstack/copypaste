import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    ...TEST_DEFAULTS,
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,mts}"],
      // The processes themselves, a few lines over create.ts and reference-host.ts.
      exclude: ["src/**/*.test.ts", "src/main.mts", "src/write-reference-host.mts"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
