import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  // The logger is what writes the lines.
  ...rules({ rootDir: import.meta.dirname, logWriters: ["src/logger.ts"] }),
]);
