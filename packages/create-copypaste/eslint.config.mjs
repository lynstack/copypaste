import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  // The build, which tsdown writes; and the templates, linted as the hosts they make
  // (apps/host-next).
  globalIgnores(["dist", "templates"]),
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // The process itself, which reads the user agent of the package manager that ran it.
    environmentReaders: ["src/main.mts"],
  }),
]);
