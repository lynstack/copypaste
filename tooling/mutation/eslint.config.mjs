import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // `pnpm test:mutation`'s runner, which takes the files to mutate as its arguments.
    environmentReaders: ["mutate-changed.mts"],
  }),
]);
