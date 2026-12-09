// The lint rules every package of the monorepo shares (docs/conventions.md). A package
// without Next.js lints with `[...plugins, ...rules({ rootDir })]`; the Next.js app registers
// the same plugins through eslint-config-next and adds `rules` after it.
import path from "node:path";
import stylistic from "@stylistic/eslint-plugin";
import vitest from "@vitest/eslint-plugin";
import { globalIgnores } from "eslint/config";
import importPlugin from "eslint-plugin-import";
import tseslint from "typescript-eslint";

const SOURCE = "**/*.{js,mjs,ts,tsx,mts}";
/** Unit tests, in any of the languages a package writes them in. */
const TESTS = "**/*.test.{ts,tsx,mts,mjs}";
/**
 * Calls that fail a test when what they check doesn't hold: `expect`, our `expect…`/`assert…`
 * helpers, and Testing Library's queries that throw when nothing matches (`getBy…`, `findBy…`,
 * and the clip page's `findText`), on their own or on a screen, tab or `within`.
 */
const ASSERTIONS = ["expect*", "assert*", "**.expect*", "**.assert*"].concat(
  ["getBy*", "getAllBy*", "findBy*", "findAllBy*", "findText"].flatMap((query) => [
    query,
    `**.${query}`,
  ]),
);
const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** TypeScript's recommended rules and the import plugin, which eslint-config-next also brings. */
export const plugins = [
  ...tseslint.configs.recommended,
  { files: [SOURCE], plugins: { import: importPlugin } },
];

/**
 * File and folder names are kebab-case, each dot-separated part of a file name too. `rootDir`:
 * where names are read from; `allowFolder`: folder names a package's tools fix besides.
 */
export function namingPlugin(rootDir, allowFolder) {
  return {
    rules: {
      "kebab-case": {
        meta: {
          type: "suggestion",
          schema: [],
          messages: { name: 'Name files and folders in kebab-case: "{{name}}".' },
        },
        create(context) {
          const parts = path.relative(rootDir, context.filename).split(path.sep);
          const file = parts.pop() ?? "";
          const bad = parts.filter((folder) => !KEBAB_CASE.test(folder) && !allowFolder(folder));
          if (!file.split(".").every((part) => KEBAB_CASE.test(part))) bad.push(file);
          return {
            Program(node) {
              for (const name of bad) context.report({ node, messageId: "name", data: { name } });
            },
          };
        },
      },
    },
  };
}

/**
 * Only the files a package names as `environmentReaders` read the environment, but
 * for `process.env.NODE_ENV`, the build's mode, which bundlers write in. Reported, however it is
 * spelled: `process.env` (dotted, computed, through `globalThis`), `env` taken out of
 * `process`, the `process` module imported, and `import.meta.env`.
 */
export const settingsPlugin = {
  rules: {
    "no-environment": {
      meta: {
        type: "problem",
        schema: [],
        messages: {
          environment:
            "Read a setting through @copypaste/config, the one reader of the environment.",
        },
      },
      create(context) {
        const report = (node) => context.report({ node, messageId: "environment" });
        // The property a member expression names, dotted or as a constant string.
        const nameOf = (node) => {
          if (!node.computed && node.property.type === "Identifier") return node.property.name;
          if (node.property.type === "Literal") return String(node.property.value);
          const { quasis } = node.property;
          return node.property.type === "TemplateLiteral" && quasis.length === 1
            ? quasis[0].value.cooked
            : null;
        };
        // An expression without the casts around it (`(import.meta as X).env`).
        const unwrap = (node) =>
          ["TSAsExpression", "TSNonNullExpression", "TSSatisfiesExpression"].includes(node.type)
            ? unwrap(node.expression)
            : node;
        const isProcess = (node) =>
          (node.type === "Identifier" && node.name === "process") ||
          (node.type === "MemberExpression" &&
            node.object.type === "Identifier" &&
            node.object.name === "globalThis" &&
            nameOf(node) === "process");
        return {
          MemberExpression(node) {
            const object = unwrap(node.object);
            const isImportMeta = object.type === "MetaProperty";
            if (!(isProcess(object) || isImportMeta) || nameOf(node) !== "env") return;
            const { parent } = node;
            const isMode =
              !isImportMeta &&
              parent.type === "MemberExpression" &&
              parent.object === node &&
              nameOf(parent) === "NODE_ENV";
            if (!isMode) report(node);
          },
          VariableDeclarator(node) {
            if (!node.init || !isProcess(unwrap(node.init)) || node.id.type !== "ObjectPattern")
              return;
            const takesEnv = node.id.properties.some(
              (property) => property.type === "Property" && property.key.name === "env",
            );
            if (takesEnv) report(node);
          },
          ImportDeclaration(node) {
            if (["process", "node:process"].includes(node.source.value)) report(node);
          },
        };
      },
    },
  },
};

/**
 * Every key the app keeps in browser storage comes from `appStorageKey` (or `clipStorageKey`,
 * which hashes a clip's name) in @copypaste/react, never a string written in place:
 * reported on Web Storage's `getItem`, `setItem` and `removeItem`, and IndexedDB's `open` and
 * `deleteDatabase`.
 */
export const storagePlugin = {
  rules: {
    "named-keys": {
      meta: {
        type: "problem",
        schema: [],
        messages: {
          literalKey:
            "Name a browser storage key with appStorageKey or clipStorageKey, never in place.",
        },
      },
      create(context) {
        const CALLS = {
          localStorage: ["getItem", "setItem", "removeItem"],
          sessionStorage: ["getItem", "setItem", "removeItem"],
          indexedDB: ["open", "deleteDatabase"],
        };
        // `localStorage`, or `window.localStorage` / `globalThis.localStorage`.
        const storageOf = (node) => {
          if (node.type === "Identifier") return node.name;
          const isGlobal =
            node.type === "MemberExpression" &&
            node.object.type === "Identifier" &&
            ["window", "globalThis", "self"].includes(node.object.name) &&
            !node.computed;
          return isGlobal ? node.property.name : null;
        };
        return {
          CallExpression(node) {
            const { callee } = node;
            if (callee.type !== "MemberExpression" || callee.computed) return;
            const methods = CALLS[storageOf(callee.object)];
            if (!methods?.includes(callee.property.name)) return;
            const [key] = node.arguments;
            if (key && ["Literal", "TemplateLiteral"].includes(key.type)) {
              context.report({ node: key, messageId: "literalKey" });
            }
          },
        };
      },
    },
  },
};

/**
 * What tests may not write: a hook that restores what every test's setup already does, a query
 * asserted present though it throws when absent, and a rejection that names no error.
 */
export const TEST_RESTRICTIONS = [
  {
    selector: `CallExpression[callee.name=/^(before|after)Each$/] CallExpression[callee.object.name="vi"][callee.property.name=/^(unstubAllGlobals|unstubAllEnvs|restoreAllMocks|useRealTimers)$/]`,
    message: "Every test already ends with this (its vitest config and test setup).",
  },
  {
    // A hook that does no more: one that resets its own state after unmounting may call it first.
    selector: [
      `CallExpression[callee.name="afterEach"] > Identifier.arguments[name="cleanup"]`,
      `CallExpression[callee.name="afterEach"] > ArrowFunctionExpression > CallExpression.body[callee.name="cleanup"]`,
      `CallExpression[callee.name="afterEach"] > :function > BlockStatement[body.length=1] > ExpressionStatement > CallExpression[callee.name="cleanup"]`,
    ].join(", "),
    message: "Every test already ends with cleanup (test/setup.ts).",
  },
  {
    selector: [
      `MemberExpression[property.name=/^(toBeTruthy|toBeDefined)$/] > CallExpression.object[callee.name="expect"] > CallExpression:matches([callee.name=/^((get|find)(All)?By\\w+|findText)$/], [callee.property.name=/^((get|find)(All)?By\\w+|findText)$/])`,
      `MemberExpression[property.name=/^(toBeTruthy|toBeDefined)$/] > CallExpression.object[callee.name="expect"] > AwaitExpression > CallExpression:matches([callee.name=/^((get|find)(All)?By\\w+|findText)$/], [callee.property.name=/^((get|find)(All)?By\\w+|findText)$/])`,
    ].join(", "),
    message: "The query already throws when nothing matches: let it stand alone.",
  },
  {
    selector: `CallExpression[arguments.length=0] > MemberExpression.callee[property.name="toThrow"] > MemberExpression.object[property.name="rejects"]`,
    message: "Name the error it rejects with, e.g. rejects.toMatchObject({ code }).",
  },
];

/**
 * The shared rules. `rootDir`: the package's folder, where its tsconfig is and names are read
 * from. `allowFolder`: folder names a package's tools fix, besides kebab-case (`[slug]`).
 * `logWriters`: the files that may write to the console, a server's one way to log.
 * `environmentReaders`: the files that may read the environment: @copypaste/config's, a process's
 * entry point that hands it on, a dev tool's.
 */
export function rules({
  rootDir,
  allowFolder = () => false,
  logWriters = [],
  environmentReaders = [],
}) {
  return [
    {
      // Type-aware linting, needed by no-deprecated.
      files: ["**/*.{ts,tsx,mts}"],
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: rootDir } },
      rules: {
        "@typescript-eslint/no-deprecated": "error",
        "@typescript-eslint/consistent-type-imports": [
          "error",
          { fixStyle: "inline-type-imports" },
        ],
        eqeqeq: ["error", "always"],
        "@typescript-eslint/no-non-null-assertion": "error",
        "@typescript-eslint/no-unused-vars": [
          "warn",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        // A server logs only through its logger, which writes the lines.
        "no-console": "error",
      },
    },
    ...(logWriters.length > 0 ? [{ files: logWriters, rules: { "no-console": "off" } }] : []),
    {
      files: [SOURCE],
      rules: {
        "import/order": [
          "error",
          {
            groups: ["builtin", "external", "internal", ["parent", "sibling", "index"]],
            // `@/` is an app's alias, `#/` a package's own imports (package.json "imports").
            pathGroups: [
              { pattern: "@/**", group: "internal" },
              { pattern: "#/**", group: "internal" },
            ],
            pathGroupsExcludedImportTypes: ["builtin"],
            "newlines-between": "never",
            alphabetize: { order: "asc", caseInsensitive: true },
          },
        ],
        // One import per module: a second one hides what the file takes from it.
        "import/no-duplicates": ["error", { "prefer-inline": true }],
      },
    },
    {
      // Prettier wraps code at 100 columns but leaves comments as written.
      files: [SOURCE],
      plugins: { "@stylistic": stylistic },
      rules: {
        "@stylistic/max-len": [
          "error",
          { code: Infinity, comments: 100, ignoreUrls: true, ignorePattern: "eslint-disable" },
        ],
      },
    },
    {
      files: [SOURCE],
      plugins: { naming: namingPlugin(rootDir, allowFolder) },
      rules: { "naming/kebab-case": "error" },
    },
    {
      files: [SOURCE],
      // Tests stub the environment; end-to-end suites run as processes of their own.
      ignores: [TESTS, "**/*.spec.ts", "e2e/**", "playwright.config.ts", ...environmentReaders],
      plugins: { settings: settingsPlugin },
      rules: { "settings/no-environment": "error" },
    },
    {
      files: [SOURCE],
      // A test may write a key as a broken page or another app on the origin would.
      ignores: [TESTS, "**/*.spec.ts", "e2e/**"],
      plugins: { storage: storagePlugin },
      rules: { "storage/named-keys": "error" },
    },
    {
      // Each package's test setup restores mocks, stubs, timers and the DOM after every test; a
      // suite that does it again hides which of its hooks do real work.
      files: [TESTS, "src/**/test/**"],
      rules: { "no-restricted-syntax": ["error", ...TEST_RESTRICTIONS] },
    },
    {
      // A test that asserts nothing passes whatever the code does.
      files: [TESTS],
      plugins: { vitest },
      rules: { "vitest/expect-expect": ["error", { assertFunctionNames: ASSERTIONS }] },
    },
    {
      // Playwright closes only its own context; `@copypaste/e2e/test` also closes those a test
      // opened itself, whose pages would stay live under every test after it.
      files: ["**/*.spec.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              {
                name: "@playwright/test",
                importNames: ["test"],
                message: "Import `test` from @copypaste/e2e/test.",
              },
            ],
          },
        ],
      },
    },
    {
      // A module past 300 lines of code is split by job; a test lists its cases.
      files: [SOURCE],
      ignores: [TESTS, "**/*.spec.ts", "**/database.types.ts"],
      rules: { "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }] },
    },
    globalIgnores([
      // Reports the tests write.
      "coverage/**",
      "reports/**",
      ".stryker-tmp/**",
      "playwright-report/**",
      "test-results/**",
      ".turbo/**",
      // Claude Code's git worktrees: other checkouts of this repo.
      ".claude/worktrees/**",
    ]),
  ];
}
