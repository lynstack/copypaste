import { defineConfig } from "vitest/config";
import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "./index.ts";

export default defineConfig({
  test: {
    ...TEST_DEFAULTS,
    include: ["*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["*.ts"],
      exclude: ["*.test.ts", "vitest.config.ts"],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 97.3,
        branches: 86.6,
        functions: 90.4,
        lines: 100,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
