import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...rules({
    rootDir: import.meta.dirname,
    // The local stacks' and the self-hosted app's runners, which hand each process its environment.
    environmentReaders: ["stack.mts", "selfhost.mts"],
  }),
]);
