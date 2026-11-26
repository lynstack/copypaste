import { TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

// `test:external`: the suite against the running server the environment names.
export default defineConfig({
  test: { ...TEST_DEFAULTS, include: ["src/external.conformance.ts"] },
});
