import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // The servers the end-to-end suites start, on the environment CI gives them.
    environmentReaders: ["src/servers.ts"],
  }),
]);
