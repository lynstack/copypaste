import { KEEP_UNDER_COVERAGE, TEST_DEFAULTS } from "@copypaste/vitest-config";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    // `server-only` throws outside an RSC bundle, and tests import server modules directly.
    alias: { "server-only": new URL("./test/server-only.ts", import.meta.url).pathname },
  },
  test: {
    // Component tests opt into a DOM with `// @vitest-environment jsdom`.
    ...TEST_DEFAULTS,
    include: ["*.test.ts", "{server,ui,test}/**/*.test.{ts,tsx}"],
    setupFiles: [...TEST_DEFAULTS.setupFiles, "./test/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["copypaste.config.ts", "{server,ui}/**/*.{ts,tsx}"],
      exclude: [
        "**/*.test.{ts,tsx}",
        // Runs only against a real store (`pnpm test:storage`).
        "**/*.contract.ts",
      ],
      reporter: ["text-summary", "html"],
      // Just under the coverage reached, raised as it rises (KEEP_UNDER_COVERAGE); never lowered.
      thresholds: {
        statements: 90.9,
        branches: 100,
        functions: 100,
        lines: 90.3,
        autoUpdate: KEEP_UNDER_COVERAGE,
      },
    },
  },
});
