import path from "node:path";
import { ESLint, Linter, RuleTester } from "eslint";
import { builtinRules } from "eslint/use-at-your-own-risk";
import tseslint from "typescript-eslint";
import { afterAll, describe, expect, it } from "vitest";
import {
  namingPlugin,
  plugins,
  rules,
  settingsPlugin,
  storagePlugin,
  TEST_RESTRICTIONS,
} from "./index.mjs";
import { reactPlugins, shownWords, words } from "./react.mjs";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.afterAll = afterAll;

const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});
const restrictedSyntax = builtinRules.get("no-restricted-syntax");

const ROOT = path.join(path.sep, "repo", "package");
const at = (file) => path.join(ROOT, file);
const kebabCase = namingPlugin(ROOT, (folder) => /^\[\w+\]$/.test(folder)).rules["kebab-case"];

tester.run("naming/kebab-case", kebabCase, {
  valid: [
    "src/clip-editor.tsx",
    "src/clip-editor.test.tsx",
    "src/pages/clip/model/text-saver.ts",
    "app/[slug]/page.tsx",
    "eslint.config.mjs",
  ].map((file) => ({ code: "", filename: at(file) })),
  invalid: [
    ["src/ClipEditor.tsx", "ClipEditor.tsx"],
    ["src/clip_editor.ts", "clip_editor.ts"],
    ["src/clip-editor.Test.ts", "clip-editor.Test.ts"],
    ["src/Pages/clip.ts", "Pages"],
    ["app/[slug]/Page.tsx", "Page.tsx"],
  ].map(([file, name]) => ({
    code: "",
    filename: at(file),
    errors: [{ messageId: "name", data: { name } }],
  })),
});

const environment = [{ messageId: "environment" }];

tester.run("storage/named-keys", storagePlugin.rules["named-keys"], {
  valid: [
    "localStorage.getItem(THEME_STORAGE_KEY);",
    "sessionStorage.setItem(storageKeyFor(slug), raw);",
    "window.localStorage.removeItem(ownerKey(slug));",
    "indexedDB.open(KEY_STORE.db, 1);",
    "cache.getItem('anything');",
  ],
  invalid: [
    "localStorage.getItem('theme');",
    "sessionStorage.setItem(`unsaved:${slug}`, raw);",
    "window.localStorage.removeItem('copypaste:owner');",
    'globalThis.sessionStorage.getItem("draft");',
    "indexedDB.open('keys', 1);",
    "indexedDB.deleteDatabase('keys');",
  ].map((code) => ({ code, errors: [{ messageId: "literalKey" }] })),
});

tester.run("settings/no-environment", settingsPlugin.rules["no-environment"], {
  valid: [
    "const mode = process.env.NODE_ENV;",
    'const mode = process["env"].NODE_ENV;',
    "const args = process.argv;",
    "const { argv } = process;",
    "const url = import.meta.url;",
    'import { readFileSync } from "node:fs";',
    // Not the process's environment: another object's, or a key that may name anything.
    "const env = settings.env;",
    "const env = other.process.env;",
    "const env = globalThis.settings.env;",
    "const value = process[name];",
    "const value = process[env];",
    "const value = process[`${prefix}env`];",
    "const host = process;",
    "const { argv, ...rest } = process;",
  ],
  invalid: [
    "const url = process.env.SITE_URL;",
    'const url = process.env["SITE_URL"];',
    'const env = process["env"];',
    "const env = process[`env`];",
    "const env = globalThis.process.env;",
    'const env = globalThis["process"].env;',
    "const { env } = process;",
    "const { argv, env } = process;",
    "const { env: settings } = globalThis.process;",
    'import process from "node:process";',
    'import { env } from "process";',
    "const env = import.meta.env;",
    "const mode = import.meta.env.NODE_ENV;",
    "const env = (import.meta as { env: object }).env;",
    "const env = (process as NodeJS.Process).env;",
    "const env = process!.env;",
    "const env = (process satisfies object).env;",
    "use(process.env);",
    "const { env = {} } = process;",
  ].map((code) => ({ code, errors: environment })),
});

/** The restrictions' cases, each code reported by the restriction at `index`, or by none. */
const restricted = (restrictions, { valid, invalid }) => ({
  valid,
  invalid: invalid.map(([code, index]) => ({
    code,
    options: restrictions,
    errors: [{ message: restrictions[index].message }],
  })),
});

const testRestrictions = restricted(TEST_RESTRICTIONS, {
  valid: [
    "beforeEach(() => vi.useFakeTimers());",
    "it('x', () => vi.useRealTimers());",
    "afterEach(() => server.close());",
    "afterEach(() => { cleanup(); localStorage.clear(); });",
    "expect(screen.getByRole('button')).toHaveTextContent('Save');",
    "expect(value).toBeTruthy();",
    "expect(screen.queryByRole('alert')).toBeNull();",
    "await expect(sending).rejects.toThrow(/offline/);",
    "await expect(sending).rejects.toMatchObject({ code: 'stale' });",
  ].map((code) => ({ code, options: TEST_RESTRICTIONS })),
  invalid: [
    ["afterEach(() => vi.restoreAllMocks());", 0],
    ["beforeEach(() => { vi.unstubAllGlobals(); });", 0],
    ["afterEach(() => vi.useRealTimers());", 0],
    ["afterEach(cleanup);", 1],
    ["afterEach(() => cleanup());", 1],
    ["afterEach(() => { cleanup(); });", 1],
    ["afterEach(function () { cleanup(); });", 1],
    ["expect(screen.getByRole('button')).toBeTruthy();", 2],
    ["expect(getAllByText('x')).toBeDefined();", 2],
    ["expect(await screen.findByRole('alert')).toBeTruthy();", 2],
    ["expect(await tab.findText('Saved')).toBeDefined();", 2],
    ["await expect(sending).rejects.toThrow();", 3],
  ],
});
tester.run("no-restricted-syntax in tests", restrictedSyntax, {
  valid: testRestrictions.valid,
  invalid: testRestrictions.invalid,
});

const WORDS = shownWords("Take the words from the catalogs.");
const wordCases = restricted(WORDS, {
  valid: [
    "<img alt={t.logo} />",
    "<button aria-label={label} />",
    '<div className="flex" />',
    "<p>{busy ? t.saving : t.saved}</p>",
    "<p>{`${count} / ${limit}`}</p>",
    "<p>{busy && <Spinner />}</p>",
  ].map((code) => ({ code, options: WORDS })),
  invalid: [
    ['<img alt="Logo" />', 0],
    ['<input placeholder="Type here" />', 0],
    ["<button aria-label={`Delete ${name}`} />", 1],
    ['<p>{busy ? "Saving" : t.saved}</p>', 2],
    ['<p>{error || "Failed"}</p>', 2],
    ["<p>{`${count} files`}</p>", 3],
  ],
});
tester.run("no-restricted-syntax for shown words", restrictedSyntax, {
  valid: wordCases.valid,
  invalid: wordCases.invalid,
});

describe("the React configs", () => {
  const WORDS_MESSAGE = "Take the words from the catalogs.";
  /** The rules that report on `code`, linted as a component file under the React configs. */
  const reported = (code, filename = "src/screen.tsx") =>
    new Linter()
      .verify(
        code,
        [
          { files: ["**/*.tsx"], languageOptions: { parser: tseslint.parser } },
          ...reactPlugins,
          ...words(WORDS_MESSAGE),
        ],
        filename,
      )
      .map(({ ruleId, message }) => (ruleId === "no-restricted-syntax" ? message : ruleId));

  it("report words, hooks out of place and inaccessible markup in a component", () => {
    const code = [
      "export function Screen({ ok }: { ok: boolean }) {",
      "  if (ok) useState(0);",
      '  return <p>{ok ? "Yes" : t.no}<img src="a.png" /> Hello</p>;',
      "}",
    ].join("\n");
    expect(reported(code).sort()).toEqual(
      [
        WORDS_MESSAGE,
        "jsx-a11y/alt-text",
        "react-hooks/rules-of-hooks",
        // The text child only: the conditional's word is the restriction's to report.
        "react/jsx-no-literals",
      ].sort(),
    );
  });

  it("let punctuation and props through, but not a string written as an expression", () => {
    const allowed = ["<p>#{a}</p>", "<p>{a} · {b}</p>", "<p>{a}: {b}</p>", '<input type="text" />'];
    for (const jsx of allowed) expect(reported(`export const A = () => ${jsx};`)).toEqual([]);
    expect(reported('export const A = () => <p>{"Hello"}</p>;')).toEqual(["react/jsx-no-literals"]);
  });

  it("leave a test's words and props TypeScript checks alone", () => {
    expect(reported('render(<p title="Hi">Hello</p>);', "src/screen.test.tsx")).toEqual([]);
    expect(reported("export const A = ({ n }: { n: number }) => <p>{n}</p>;")).toEqual([]);
  });
});

describe("the shared rules, as a package lints with them", () => {
  // A package of fixtures with a tsconfig, whose files type-aware rules may read: linted with
  // other text.
  const rootDir = path.join(import.meta.dirname, "lint-fixtures");
  const eslint = new ESLint({
    cwd: rootDir,
    overrideConfigFile: true,
    overrideConfig: [
      ...plugins,
      ...rules({
        rootDir,
        logWriters: ["log-writer.ts"],
        environmentReaders: ["environment-reader.ts"],
      }),
    ],
  });
  /** The rules that report on `code` linted as `file`, a file of that package. */
  const reported = async (file, code) => {
    const [result] = await eslint.lintText(`${code}\nexport {};\n`, {
      filePath: path.join(rootDir, file),
    });
    return result.messages.map((message) => message.ruleId ?? message.message).sort();
  };
  /** A test whose body is `body`, as a test file writes one. */
  const testOf = (body) => `import { it } from "vitest";\nit("does", async () => {\n${body}\n});`;
  const longComment = `// ${"x".repeat(98)}`;
  const longModule = Array.from({ length: 301 }, (_, i) => `export const a${i} = ${i};`);

  it.each([
    ["module.ts", "console.log(1);", ["no-console"]],
    ["log-writer.ts", "console.log(1);", []],
    ["module.ts", "export const same = (a: number) => a == 1;", ["eqeqeq"]],
    [
      "module.ts",
      "export const first = (list: number[] | null) => list![0];",
      ["@typescript-eslint/no-non-null-assertion"],
    ],
    ["module.ts", "const unused = 1;", ["@typescript-eslint/no-unused-vars"]],
    ["module.ts", "const _unused = 1;", []],
    [
      "module.ts",
      "/** @deprecated Use another. */\nconst old = () => 1;\nexport const value = old();",
      ["@typescript-eslint/no-deprecated"],
    ],
    [
      "module.ts",
      'import { Shape } from "./shape.ts";\nexport const c: Shape | null = null;',
      ["@typescript-eslint/consistent-type-imports"],
    ],
    ["module.ts", "export const url = process.env.SITE_URL;", ["settings/no-environment"]],
    ["module.ts", 'export const theme = localStorage.getItem("theme");', ["storage/named-keys"]],
    ["module.test.ts", 'export const theme = localStorage.getItem("theme");', []],
    ["environment-reader.ts", "export const url = process.env.SITE_URL;", []],
    ["module.test.ts", "export const url = process.env.SITE_URL;", []],
    [
      "module.ts",
      'import path from "node:path";\nimport { readFileSync } from "node:fs";\nexport { path, readFileSync };',
      ["import/order"],
    ],
    [
      "module.ts",
      'import { join } from "node:path";\nimport { dirname } from "node:path";\nexport { join, dirname };',
      ["import/no-duplicates", "import/no-duplicates"],
    ],
    ["module.ts", longComment, ["@stylistic/max-len"]],
    ["module.ts", `export const long = "${"x".repeat(120)}";`, []],
    ["module.ts", longModule.join("\n"), ["max-lines"]],
    ["module.test.ts", longModule.join("\n"), []],
    ["module.test.ts", "afterEach(() => vi.restoreAllMocks());", ["no-restricted-syntax"]],
    ["module.ts", "afterEach(() => vi.restoreAllMocks());", []],
    ["Bad_Name.mjs", "", ["naming/kebab-case"]],
    ["Bad_Folder/module.mjs", "", ["naming/kebab-case"]],
    ["module.ts", "export const f = (_unused: number) => 1;", []],
    ["module.ts", "const { env } = settings;\nexport { env };", []],
    ["module.ts", "export const value = process[`env${suffix}`];", []],
    ...["e2e/flow.spec.ts", "e2e/steps.ts", "src/flow.spec.ts", "playwright.config.ts"].map(
      (file) => [file, "export const url = process.env.SITE_URL;", []],
    ),
    [
      "e2e/flow.spec.ts",
      'import { test } from "@playwright/test";\nexport { test };',
      ["no-restricted-imports"],
    ],
    ["e2e/flow.spec.ts", 'import { expect } from "@playwright/test";\nexport { expect };', []],
    ["e2e/steps.ts", 'import { test } from "@playwright/test";\nexport { test };', []],
    ["database.types.ts", longModule.join("\n"), []],
    ...["module.test.mjs", "module.test.mts", "screen.test.tsx"].flatMap((file) => [
      [file, longModule.join("\n"), []],
      [file, "afterEach(() => vi.restoreAllMocks());", ["no-restricted-syntax"]],
      [file, "export const url = process.env.SITE_URL;", []],
      [file, testOf("await settle();"), ["vitest/expect-expect"]],
    ]),
    ["module.test.ts", testOf("await settle();"), ["vitest/expect-expect"]],
    ["module.ts", testOf("await settle();"), []],
    ...[
      "expect(1).toBe(1);",
      "await expect(load()).rejects.toThrow(TypeError);",
      'expectRefusal(res, 409, "stale");',
      "await expectConverged(a, b);",
      "assertSaved(world);",
      'getByText("Saved");',
      'getAllByRole("row");',
      'await findByRole("alert");',
      'await findAllByText("x");',
      'screen.getByRole("button");',
      'within(row).getByText("a.txt");',
      'await tab.findByText("Saved");',
      "await a.findText(/saved/i);",
    ].map((assertion) => ["module.test.ts", testOf(assertion), []]),
    ["src/flow.spec.ts", longModule.join("\n"), []],
    [
      "module.ts",
      [...longModule.slice(2), "", "", "// a comment", "/* and another */"].join("\n"),
      [],
    ],
    ["src/test/double.ts", "afterEach(() => vi.restoreAllMocks());", ["no-restricted-syntax"]],
    [
      "module.ts",
      [
        'import { readFileSync } from "node:fs";',
        'import { expect } from "vitest";',
        'import { b } from "#/own";',
        'import { a } from "@/app";',
        'import { c } from "../up.ts";',
        'import { d } from "./a.ts";',
        'import { e } from "./B.ts";',
        "export { readFileSync, expect, a, b, c, d, e };",
      ].join("\n"),
      [],
    ],
    [
      "module.ts",
      'import { b } from "#/own";\nimport { expect } from "vitest";\nexport { b, expect };',
      ["import/order"],
    ],
    [
      "module.ts",
      'import { c } from "../up.ts";\nimport { a } from "@/app";\nexport { a, c };',
      ["import/order"],
    ],
    [
      "module.ts",
      'import type { Shape } from "./shape.ts";\nimport { kind } from "./shape.ts";\nexport type { Shape };\nexport { kind };',
      ["import/no-duplicates", "import/no-duplicates"],
    ],
    ["module.ts", `// See https://example.com/${"x".repeat(100)}`, []],
    [
      "module.ts",
      `// eslint-disable-next-line no-console -- ${"x".repeat(100)}\nconsole.log(1);`,
      [],
    ],
  ])("report on %s: %s", async (file, code, ruleIds) => {
    expect(await reported(file, code)).toEqual(ruleIds);
  });

  it("lints no report a test run writes", async () => {
    const reports = ["coverage", "reports", ".stryker-tmp", "playwright-report", "test-results"];
    for (const folder of [...reports, ".turbo", ".claude/worktrees"]) {
      const file = `${folder}/a.mjs`;
      expect(await eslint.isPathIgnored(path.join(rootDir, file))).toBe(true);
    }
    expect(await eslint.isPathIgnored(path.join(rootDir, "src/a.mjs"))).toBe(false);
  });
});
