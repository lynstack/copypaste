import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // Runs dbmate on this process's environment, which it hands on whole, reading no setting.
    environmentReaders: ["src/migrate.ts"],
  }),
]);
