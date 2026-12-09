import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // `pnpm release:pack`, which takes the tag and the folder as its arguments.
    environmentReaders: ["pack-release.mts"],
  }),
]);
