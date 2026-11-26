import { repoFile } from "./repo-file.ts";

/**
 * A package `pnpm-workspace.yaml` patches, and the one version its patch applies to, or
 * `undefined` when it applies to every version.
 */
export type PatchedDependency = { name: string; version: string | undefined };

/** An entry of `patchedDependencies`: `"name@version": patches/file.patch`, quoted or not. */
const ENTRY = /^ {2}"?(@[^@"\s/]+\/[^@"\s]+|[^@"\s]+)(?:@([^"\s]+?))?"?:/;
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

/**
 * Each package of `patchedDependencies` in `workspace` (pnpm-workspace.yaml's text, which it
 * reads by default). A patch applies only inside this workspace: a package we publish that
 * runs a patched one builds its patched copy in. Throws on an entry it can't read, or one
 * naming a range rather than a version, which no check here would follow.
 */
export function patchedDependencies(
  workspace = repoFile("pnpm-workspace.yaml"),
): PatchedDependency[] {
  const lines = workspace.split("\n");
  const start = lines.indexOf("patchedDependencies:");
  if (start === -1) return [];
  const entries = lines.slice(start + 1);
  const end = entries.findIndex((line) => line !== "" && !line.startsWith(" "));
  return (end === -1 ? entries : entries.slice(0, end))
    .filter((line) => line !== "")
    .map((line) => {
      const [, name, version] = ENTRY.exec(line) ?? [];
      if (!name) throw new Error(`Can't read the patched dependency "${line.trim()}"`);
      if (version !== undefined && !EXACT_VERSION.test(version)) {
        throw new Error(`${name} is patched for a range, ${version}, not one version`);
      }
      return { name, version };
    });
}
