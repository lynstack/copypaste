import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  // The build, which tsdown writes.
  globalIgnores(["dist"]),
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // The process itself, which hands the rest the environment in its `CliIo`.
    environmentReaders: ["src/main.mts"],
  }),
]);
