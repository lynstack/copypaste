import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    // Component tests opt into a DOM with `// @vitest-environment jsdom`.
    ...TEST_DEFAULTS,
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: [...TEST_DEFAULTS.setupFiles, "./test/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        // Test doubles the component tests share.
        "src/*/*/test/**",
      ],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 98.2,
        branches: 95.3,
        functions: 97.9,
        lines: 99.4,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
