import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // Its reader of the environment, and the variable a bundler writes the build's settings into.
    environmentReaders: ["src/source.ts", "src/at-build.ts"],
  }),
]);
