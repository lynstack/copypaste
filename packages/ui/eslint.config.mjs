import { plugins, rules } from "@copypaste/eslint-config";
import { reactPlugins, words } from "@copypaste/eslint-config/react";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...plugins,
  ...reactPlugins,
  // A generic library has no words of its own: its callers pass every label.
  ...words("Take this word as a prop: the library has no words of its own."),
  ...rules({ rootDir: import.meta.dirname }),
]);
