import type { Specifier } from "./generated/package-json.ts";
import { HOST_PACKAGE_VERSIONS, PUBLISHED_PACKAGE } from "./host-packages.ts";

/** The packages the `catalog:` of a pnpm-workspace.yaml's text names, with each one's version. */
export function workspaceCatalog(workspaceYaml: string): Map<string, string> {
  const block = /^catalog:\n((?: {2}.*\n)+)/m.exec(workspaceYaml)?.[1];
  if (block === undefined) throw new Error("pnpm-workspace.yaml has no catalog");
  const entries = block.split("\n").flatMap((line) => {
    // A comment after the version, as YAML allows.
    const entry = /^ {2}"?([^":#]+)"?: (\S+)(?: +#.*)?$/.exec(line);
    return entry?.[1] && entry[2] ? [[entry[1], entry[2]] as const] : [];
  });
  return new Map(entries);
}

/**
 * Versions as a host in this repository's workspace names them: the package by `workspace:*`,
 * a package the catalog holds by `catalog:`, any other at its version.
 */
export function workspaceSpecifier(catalog: ReadonlyMap<string, string>): Specifier {
  return (name) => {
    if (name === PUBLISHED_PACKAGE) return "workspace:*";
    return catalog.has(name) ? "catalog:" : HOST_PACKAGE_VERSIONS[name];
  };
}

/**
 * Versions as a project of its own names them: each at its version, the package at `copypaste`,
 * a version or any specifier npm takes (a tarball's `file:` path, for a test of the packed one).
 */
export function standaloneSpecifier(copypaste: string): Specifier {
  return (name) => (name === PUBLISHED_PACKAGE ? copypaste : HOST_PACKAGE_VERSIONS[name]);
}
