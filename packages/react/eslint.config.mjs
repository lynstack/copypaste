import { plugins, rules } from "@copypaste/eslint-config";
import { reactPlugins, words } from "@copypaste/eslint-config/react";
import { defineConfig } from "eslint/config";

const LAYERS = ["app", "pages", "entities", "shared"];

// `group` patterns are gitignore's, where an unescaped leading `#` makes the pattern a comment.

/** Imports that bypass a slice's (or a shared segment's) index.ts, its public API. */
const PUBLIC_API = {
  group: LAYERS.map((layer) => `\\#/${layer}/*/*`),
  message: "Import from the slice's public API (its index.ts), not its internals.",
};

/** Feature-Sliced Design: a layer imports only from layers below it. */
function fsdBoundaries() {
  return LAYERS.map((layer, i) => {
    const higher = LAYERS.slice(0, i);
    const patterns = [PUBLIC_API];
    if (higher.length > 0) {
      patterns.push({
        group: higher.map((h) => `\\#/${h}/*`),
        message: `The ${layer} layer may only import from layers below it.`,
      });
    }
    return {
      files: [`src/${layer}/**/*.{ts,tsx}`],
      rules: { "no-restricted-imports": ["error", { patterns }] },
    };
  });
}

export default defineConfig([
  ...plugins,
  ...reactPlugins,
  // Every word a person sees or hears comes from the catalogs (src/shared/i18n/messages).
  ...words("Take words a person sees from the catalogs in src/shared/i18n/messages."),
  ...rules({ rootDir: import.meta.dirname }),
  {
    // Text saves name no Idempotency-Key, so they could slip a write past the outbox: only the
    // text savers send them; every other write needs a key only the outbox mints
    // (docs/architecture/concurrency.md).
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "**/*.test.{ts,tsx}",
      "src/**/test/**",
      "src/pages/clip/model/text/{empty-clip,text-appender,text-saver}.ts",
    ],
    rules: {
      "no-restricted-properties": [
        "error",
        // On any object, so a renamed or destructured client is caught too; a DOM node's
        // `append` is `appendChild` here.
        ...["saveText", "append"].map((property) => ({
          property,
          message: "Only the text savers save text; any other write goes through the outbox.",
        })),
      ],
    },
  },
  ...fsdBoundaries(),
]);
