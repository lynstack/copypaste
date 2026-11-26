import { describe, expect, it } from "vitest";
import { HOST_PACKAGE_VERSIONS } from "./host-packages.ts";
import { standaloneSpecifier, workspaceCatalog, workspaceSpecifier } from "./specifiers.ts";

const YAML = `packages:
  - apps/*

own-catalog:
  next: 1.0.0

catalog:
  "@opentelemetry/api": 1.10.0
  postgres: 4.1.1 # pinned

patchedDependencies:
  x: y
`;

describe("workspaceCatalog", () => {
  it("reads each package of the catalog with its version, quoted or not, commented or not", () => {
    expect([...workspaceCatalog(YAML)]).toEqual([
      ["@opentelemetry/api", "1.10.0"],
      ["postgres", "4.1.1"],
    ]);
  });

  it("refuses a file with no catalog", () => {
    expect(() => workspaceCatalog("packages:\n  - apps/*\n")).toThrow(
      "pnpm-workspace.yaml has no catalog",
    );
  });
});

describe("workspaceSpecifier", () => {
  const specifier = workspaceSpecifier(workspaceCatalog(YAML));

  it.each([
    ["the package", "@lynstack/copypaste", "workspace:*"],
    ["a package the catalog holds", "postgres", "catalog:"],
    ["any other", "next", HOST_PACKAGE_VERSIONS.next],
  ] as const)("names %s as %s", (_case, name, expected) => {
    expect(specifier(name)).toBe(expected);
  });
});

describe("standaloneSpecifier", () => {
  it("names the package as given, and every other at its version", () => {
    const specifier = standaloneSpecifier("file:/tmp/copypaste.tgz");
    expect(specifier("@lynstack/copypaste")).toBe("file:/tmp/copypaste.tgz");
    expect(specifier("postgres")).toBe(HOST_PACKAGE_VERSIONS.postgres);
  });
});
