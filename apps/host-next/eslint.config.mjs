import { rules } from "@copypaste/eslint-config";
import { words } from "@copypaste/eslint-config/react";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import jsxA11y from "eslint-plugin-jsx-a11y";

/** Folder names Next.js fixes: a route param (`[slug]`, `[...path]`) or group (`(host)`). */
const allowFolder = (name) =>
  /^\[(\.\.\.)?[a-zA-Z]+\]$/.test(name) || /^\([a-z]+(-[a-z]+)*\)$/.test(name);

const WORDS_MESSAGE =
  "Take words a person sees from the catalogs in @copypaste/react (src/shared/i18n/messages).";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Before the shared rules, whose rule for test files and doubles takes no-restricted-syntax.
  // Every word a person sees or hears comes from @copypaste/react's catalogs.
  ...words(WORDS_MESSAGE),
  ...rules({
    rootDir: import.meta.dirname,
    allowFolder,
    // Sets the port and host the standalone server it starts binds to; and the server's start-up
    // hook, which reads NEXT_RUNTIME, the runtime Next.js runs it on, as Next.js's docs do.
    environmentReaders: ["scripts/start-standalone.mts", "instrumentation.ts"],
  }),
  {
    // Next registers the plugin with a few of its rules; this turns on all it recommends.
    files: ["**/*.tsx"],
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
