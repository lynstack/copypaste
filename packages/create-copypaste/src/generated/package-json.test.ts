import { describe, expect, it } from "vitest";
import type { HostSelection } from "../selection.ts";
import { packageJson } from "./package-json.ts";
import { ONE_EACH, TEST_SPECIFIER } from "../test/selections.ts";

type Manifest = {
  name: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  [field: string]: unknown;
};

const manifestOf = (selection: HostSelection, overlay: Record<string, unknown> = {}) =>
  JSON.parse(packageJson("my-host", selection, TEST_SPECIFIER, overlay)) as Manifest;

describe("packageJson", () => {
  it("names the host, and each package at the version its specifier gives", () => {
    const manifest = manifestOf(ONE_EACH);
    expect(manifest.name).toBe("my-host");
    expect(manifest.dependencies.next).toBe("next@test");
    expect(manifest.dependencies["@lynstack/copypaste"]).toBe("@lynstack/copypaste@test");
    expect(manifest.devDependencies.typescript).toBe("typescript@test");
    // Its scripts are TypeScript, which Node runs as it is from 26 on.
    expect(manifest.engines).toEqual({ node: ">=26" });
  });

  // What each choice adds, against a host of the first choice of every axis.
  it.each([
    ["postgres", { db: ["postgres"] }, { dependencies: ["postgres"], scripts: ["db:migrate"] }],
    [
      "postgrest",
      { db: ["postgrest"] },
      { dependencies: ["@supabase/postgrest-js"], scripts: ["db:migrate"] },
    ],
    ["the node runtime", { runtimes: ["node"] }, { scripts: ["start"] }],
  ] as const)("adds what %s needs", (_case, change, adds) => {
    const manifest = manifestOf({ ...ONE_EACH, ...change });
    for (const name of "dependencies" in adds ? adds.dependencies : []) {
      expect(manifest.dependencies).toHaveProperty([name]);
    }
    for (const name of "scripts" in adds ? adds.scripts : []) {
      expect(manifest.scripts).toHaveProperty([name]);
    }
  });

  it.each([
    ["postgres", { db: ["postgrest"] }, "dependencies", "postgres"],
    ["@supabase/postgrest-js", { db: ["postgres"] }, "dependencies", "@supabase/postgrest-js"],
    ["start", { runtimes: ["vercel"] }, "scripts", "start"],
  ] as const)("leaves out %s when nothing chosen needs it", (_case, change, field, name) => {
    expect(manifestOf({ ...ONE_EACH, ...change })[field]).not.toHaveProperty([name]);
  });

  it("lists a package two choices need once, and the dependencies sorted by name", () => {
    const { dependencies } = manifestOf({ ...ONE_EACH, db: ["postgrest", "postgres"] });
    const names = Object.keys(dependencies);
    expect(names).toEqual([...names].sort());
    expect(names.filter((name) => name === "postgres")).toEqual(["postgres"]);
  });

  it("adds the overlay's fields and entries after the generated ones", () => {
    const manifest = manifestOf(ONE_EACH, {
      license: "MIT",
      scripts: { lint: "eslint" },
      devDependencies: { "@aaa/tool": "1.0.0" },
    });
    expect(Object.keys(manifest).slice(0, 4)).toEqual(["name", "version", "private", "license"]);
    expect(Object.keys(manifest.scripts).at(-1)).toBe("lint");
    // Sorted with the generated ones, as a package manager writes them.
    expect(Object.keys(manifest.devDependencies)[0]).toBe("@aaa/tool");
  });

  it("writes its own fields, in order, with the overlay's after the host's head", () => {
    const manifest = manifestOf(ONE_EACH, { license: "MIT", scripts: { lint: "eslint" } });
    expect(Object.keys(manifest)).toEqual([
      "name",
      "version",
      "private",
      "license",
      "type",
      "scripts",
      "dependencies",
      "devDependencies",
      "engines",
    ]);
    expect([manifest.version, manifest.private, manifest.type]).toEqual(["0.1.0", true, "module"]);
  });

  it("installs exactly what the choices need, a choice that needs nothing adding nothing", () => {
    const manifest = manifestOf(ONE_EACH);
    expect(Object.keys(manifest.dependencies)).toEqual([
      "@ark-ui/react",
      "@codemirror/state",
      "@codemirror/view",
      "@lynstack/copypaste",
      "@opentelemetry/api",
      "@opentelemetry/context-async-hooks",
      "@opentelemetry/core",
      "@opentelemetry/exporter-trace-otlp-proto",
      "@opentelemetry/resources",
      "@opentelemetry/sdk-trace",
      "@supabase/postgrest-js",
      "@vercel/analytics",
      "@vercel/speed-insights",
      "next",
      "react",
      "react-dom",
      "server-only",
      "yjs",
    ]);
    expect(Object.keys(manifest.devDependencies)).toEqual([
      "@tailwindcss/turbopack",
      "@types/node",
      "@types/react",
      "@types/react-dom",
      "babel-plugin-react-compiler",
      "tailwindcss",
      "typescript",
    ]);
  });

  it("pins the package manager it is given, and none when given none", () => {
    const pinned = JSON.parse(
      packageJson("my-host", ONE_EACH, TEST_SPECIFIER, {}, "pnpm@1.2.3"),
    ) as Manifest;
    expect(pinned.packageManager).toBe("pnpm@1.2.3");
    expect(Object.keys(pinned).at(-1)).toBe("packageManager");
    expect(manifestOf(ONE_EACH)).not.toHaveProperty(["packageManager"]);
  });

  it.each([
    ["a generated script", { scripts: { build: "other" } }, "package.scripts sets build,"],
    ["two generated scripts", { scripts: { build: "a", dev: "b" } }, "sets build, dev, which"],
    ["a generated dependency", { dependencies: { next: "1" } }, "package.dependencies sets next"],
    ["the name", { name: "other" }, "package sets name"],
    ["the module type", { type: "commonjs" }, "package sets type"],
    ["the engines", { engines: {} }, "package sets engines"],
    ["the package manager", { packageManager: "yarn@4" }, "package sets packageManager"],
    ["scripts that are a list", { scripts: ["build"] }, "package.scripts must be an object"],
    ["scripts that are text", { scripts: "build" }, "package.scripts must be an object"],
    ["scripts that are null", { scripts: null }, "package.scripts must be an object"],
    [
      "a generated tool",
      { devDependencies: { typescript: "1" } },
      "package.devDependencies sets typescript",
    ],
  ])("refuses an overlay that changes %s", (_case, overlay, message) => {
    expect(() => manifestOf(ONE_EACH, overlay)).toThrow(message);
  });
});
