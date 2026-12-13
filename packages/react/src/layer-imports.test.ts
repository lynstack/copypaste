import path from "node:path";
import { HEAVY_TEST_TIMEOUT_MS } from "@copypaste/vitest-config";
import { ESLint } from "eslint";
import { expect, it } from "vitest";

// Only the rule under test, without type information: building the package's TypeScript program
// took most of a minute under the full suite's load, and no-restricted-imports needs none of it.
const eslint = new ESLint({
  cwd: path.join(import.meta.dirname, ".."),
  overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  ruleFilter: ({ ruleId }) => ruleId === "no-restricted-imports",
});

/** A file of each layer, whose path picks the layer's rules; the code linted is the case's. */
const IN_LAYER = {
  app: "src/app/layout/site-chrome.tsx",
  pages: "src/pages/error/ui/error-page.tsx",
  entities: "src/entities/clip/index.ts",
  shared: "src/shared/navigation/navigation.tsx",
};

const LOWER_ONLY = (layer: string) => `The ${layer} layer may only import from layers below it.`;
const PUBLIC_API = "Import from the slice's public API (its index.ts), not its internals.";

it.each([
  { layer: "app", from: "#/pages/error", refused: null },
  { layer: "app", from: "#/shared/ui", refused: null },
  { layer: "pages", from: "#/app/theme", refused: LOWER_ONLY("pages") },
  { layer: "pages", from: "#/entities/clip", refused: null },
  { layer: "entities", from: "#/pages/clip", refused: LOWER_ONLY("entities") },
  { layer: "shared", from: "#/app/layout", refused: LOWER_ONLY("shared") },
  { layer: "shared", from: "#/entities/clip", refused: LOWER_ONLY("shared") },
  { layer: "pages", from: "#/shared/ui/button", refused: PUBLIC_API },
] as const)(
  "refuses the $layer layer an import of $from only when it breaks a layer rule",
  async ({ layer, from, refused }) => {
    const [result] = await eslint.lintText(`export * from "${from}";\n`, {
      filePath: IN_LAYER[layer],
    });
    const messages = (result?.messages ?? [])
      .filter((message) => message.ruleId === "no-restricted-imports")
      .map((message) => message.message);
    expect(messages).toEqual(refused === null ? [] : [expect.stringContaining(refused)]);
  },
  HEAVY_TEST_TIMEOUT_MS,
);
