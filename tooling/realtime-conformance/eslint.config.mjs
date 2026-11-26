import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // The running server the suite is pointed at, as its operator or CI gives it.
    environmentReaders: ["src/external.conformance.ts"],
  }),
]);
