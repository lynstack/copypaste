import { readdirSync } from "node:fs";
import path from "node:path";
import { patchedDependencies, repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { manifest, PACKAGES, packageNames, PROGRAMS, PUBLISHED } from "./workspace-packages";

const PRIVATE_SCOPE = "@copypaste/";

/** The libraries the published package builds in: every one of ours but itself. */
const builtIn = packageNames.filter((name) => !PROGRAMS.includes(name) && name !== PUBLISHED);

const published = manifest(PUBLISHED);

/** The npm packages the published package builds into `dist/`, as its last build wrote them. */
const inlined = published.inlinedDependencies ?? {};

/**
 * Each npm package the built-in libraries name in `field`, with every specifier they give it,
 * but the ones built in.
 */
function specifiers(field: "dependencies" | "peerDependencies"): Map<string, Set<string>> {
  const named = new Map<string, Set<string>>();
  for (const name of builtIn) {
    for (const [library, specifier] of Object.entries(manifest(name)[field] ?? {})) {
      if (library.startsWith(PRIVATE_SCOPE) || library in inlined) continue;
      named.set(library, (named.get(library) ?? new Set()).add(specifier));
    }
  }
  return named;
}

/** `field`'s npm packages by their one specifier; a library given two keeps both, joined. */
const merged = (field: "dependencies" | "peerDependencies") =>
  Object.fromEntries(
    [...specifiers(field)].map(([library, given]) => [library, [...given].join(" | ")]),
  );

const sorted = (record: Record<string, unknown> = {}) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

// The built-in libraries' own manifests aren't published: what they import from npm, the
// published package declares, or a host's install misses it (tsdown fails on one left out).
describe("the published package's npm packages", () => {
  it.each(["dependencies", "peerDependencies"] as const)(
    "are its built-in libraries' %s, each by the one specifier they all give it",
    (field) => {
      expect(sorted(published[field])).toEqual(sorted(merged(field)));
    },
  );

  it("are each either a dependency or a peer, never both", () => {
    const peers = specifiers("peerDependencies");
    expect([...specifiers("dependencies").keys()].filter((library) => peers.has(library))).toEqual(
      [],
    );
  });

  // A patch applies in this workspace alone: a host installing one from npm would run it unpatched.
  // tsdown writes inlinedDependencies on a build, so a change to what it builds in fails here
  // until one runs.
  it.each(patchedDependencies())("build in $name, at the version patched", (patched) => {
    expect(Object.keys(inlined)).toContain(patched.name);
    // A patch that names no version fits whichever was built in.
    expect(inlined[patched.name]).toBe(patched.version ?? inlined[patched.name]);
  });

  it("mark optional the peers a built-in library marks optional", () => {
    const optional = Object.fromEntries(
      builtIn.flatMap((name) => Object.entries(manifest(name).peerDependenciesMeta ?? {})),
    );
    expect(sorted(published.peerDependenciesMeta)).toEqual(sorted(optional));
  });
});

const SOURCES = path.join(PACKAGES, PUBLISHED, "src");

/** Each module in the published package's src/, by its path from there without `.ts`. */
const subpaths = readdirSync(SOURCES, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts"))
  .map((file) => file.slice(0, -".ts".length));

// The published package holds no code: each subpath is a private package's, under its name.
describe("the published package's subpaths", () => {
  it.each(subpaths)(
    "%s re-exports the private subpath of its name, and nothing else",
    (subpath) => {
      expect(repoFile(`packages/${PUBLISHED}/src/${subpath}.ts`)).toBe(
        `export * from "${PRIVATE_SCOPE}${subpath}";\n`,
      );
    },
  );

  it("are the exports of its manifest in the workspace, each its source", () => {
    expect(sorted(typeof published.exports === "object" ? published.exports : {})).toEqual(
      sorted({
        ...Object.fromEntries(subpaths.map((subpath) => [`./${subpath}`, `./src/${subpath}.ts`])),
        "./package.json": "./package.json",
        "./styles.css": "./styles/workspace.css",
      }),
    );
  });

  // What ships: tsdown writes it on a build, so a subpath added since fails here until one runs.
  it("are the exports it publishes, each its build", () => {
    expect(sorted(published.publishConfig?.exports)).toEqual(
      sorted({
        ...Object.fromEntries(subpaths.map((subpath) => [`./${subpath}`, `./dist/${subpath}.mjs`])),
        "./package.json": "./package.json",
        "./styles.css": "./dist/styles.css",
      }),
    );
  });
});
