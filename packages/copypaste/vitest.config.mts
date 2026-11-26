import { TEST_DEFAULTS } from "@copypaste/vitest-config";
import { defineConfig } from "vitest/config";

// The package holds no code of its own to cover: its tests check what the build makes.
export default defineConfig({ test: { ...TEST_DEFAULTS, include: ["test/**/*.test.ts"] } });
