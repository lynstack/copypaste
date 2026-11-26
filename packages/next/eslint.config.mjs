import { plugins, rules } from "@copypaste/eslint-config";
import { reactPlugins, words } from "@copypaste/eslint-config/react";
import { defineConfig } from "eslint/config";

/** Folder names Next.js fixes: a route's param (`[slug]`). */
const allowFolder = (name) => /^\[(\.\.\.)?[a-zA-Z]+\]$/.test(name);

export default defineConfig([
  ...plugins,
  ...reactPlugins,
  // Every word a person sees or hears comes from @copypaste/react's catalogs.
  ...words("Take words a person sees from @copypaste/react's catalogs."),
  ...rules({ rootDir: import.meta.dirname, allowFolder }),
]);
