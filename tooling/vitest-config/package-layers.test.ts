// Keeps the packages' dependencies pointing one way, as docs/development.md's layers say: a package
// depends at run time only on packages of a lower layer, so a driver never depends on the API it
// serves, nor a leaf on what composes it.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoFile, ROOT } from "./repo-file.ts";

type Manifest = { name: string; dependencies?: Record<string, string> };

/** The heading of the table in docs/development.md that places each package in a layer. */
const LAYERS_HEADING = "### Which package may depend on which";

/**
 * Each package's layer, from the table under `LAYERS_HEADING`: rows of a layer's number and the
 * packages in it, each in backticks.
 */
function layersOf(doc: string): Map<string, number> {
  const start = doc.indexOf(LAYERS_HEADING);
  if (start < 0) throw new Error(`docs/development.md has no "${LAYERS_HEADING}"`);
  const section = doc.slice(start + LAYERS_HEADING.length).split(/\n#/)[0] ?? "";
  const layers = new Map<string, number>();
  for (const row of section.matchAll(/^\| (\d+) +\|(.+)\|$/gm)) {
    for (const [, name] of (row[2] ?? "").matchAll(/`([^`]+)`/g)) {
      if (name) layers.set(name, Number(row[1]));
    }
  }
  return layers;
}

/** Each dependency of `manifest` on a workspace package that isn't in a lower layer. */
function upwardDependencies(manifest: Manifest, layers: Map<string, number>): string[] {
  const own = layers.get(manifest.name);
  return Object.keys(manifest.dependencies ?? {}).filter((name) => {
    const theirs = layers.get(name);
    return theirs !== undefined && (own === undefined || theirs >= own);
  });
}

const LAYERS = layersOf(repoFile("docs/development.md"));

/** Every package's manifest; a folder with none is a tool's (`packages/node_modules/.vite`). */
const MANIFESTS = readdirSync(path.join(ROOT, "packages"))
  .filter((folder) => existsSync(path.join(ROOT, "packages", folder, "package.json")))
  .map((folder) => JSON.parse(repoFile(`packages/${folder}/package.json`)) as Manifest);

describe("the packages' layers", () => {
  it.each(MANIFESTS.map((manifest) => [manifest.name, manifest] as const))(
    "places %s, and it depends only on lower layers",
    (name, manifest) => {
      expect(LAYERS.has(name)).toBe(true);
      expect(upwardDependencies(manifest, LAYERS)).toEqual([]);
    },
  );

  it("names only packages that exist", () => {
    const names = new Set(MANIFESTS.map(({ name }) => name));
    expect([...LAYERS.keys()].filter((name) => !names.has(name))).toEqual([]);
  });
});

describe("upwardDependencies", () => {
  const layers = new Map([
    ["@copypaste/core", 0],
    ["@copypaste/server", 4],
    ["@copypaste/realtime", 4],
  ]);
  const depending = (name: string, ...on: string[]) => ({
    name,
    dependencies: Object.fromEntries(on.map((dependency) => [dependency, "workspace:*"])),
  });

  it.each([
    { when: "on a lower layer", on: ["@copypaste/core"], upward: [] },
    { when: "on its own layer", on: ["@copypaste/server"], upward: ["@copypaste/server"] },
    { when: "on a package outside the workspace", on: ["valibot"], upward: [] },
  ])("finds a dependency $when: $upward", ({ on, upward }) => {
    expect(upwardDependencies(depending("@copypaste/realtime", ...on), layers)).toEqual(upward);
  });

  it("finds every workspace dependency of a package no layer holds", () => {
    expect(upwardDependencies(depending("@copypaste/new", "@copypaste/core"), layers)).toEqual([
      "@copypaste/core",
    ]);
  });
});
