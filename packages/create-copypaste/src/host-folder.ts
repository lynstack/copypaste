// The files a host is written with in its folder, which decides its package's name and, for a
// host in a workspace, its versions and its path in it.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import generator from "../package.json" with { type: "json" };
import { planHost, type HostPlan, type PlanOptions } from "./plan.ts";
import type { HostSpec } from "./selection.ts";
import { standaloneSpecifier, workspaceCatalog, workspaceSpecifier } from "./specifiers.ts";

/** The nearest folder at or above `folder` holding a pnpm-workspace.yaml: the workspace's root. */
function workspaceRoot(folder: string): string {
  for (let at = folder; ; at = path.dirname(at)) {
    if (existsSync(path.join(at, "pnpm-workspace.yaml"))) return at;
    if (path.dirname(at) === at) throw new Error(`${folder} is in no pnpm workspace`);
  }
}

/** What a host in `folder` takes from where it sits: its versions, and its path in a workspace. */
function placed(host: HostSpec, folder: string, copypaste: string): Omit<PlanOptions, "name"> {
  if (host.placement === "standalone") return { specifier: standaloneSpecifier(copypaste) };
  const root = workspaceRoot(folder);
  const catalog = workspaceCatalog(readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8"));
  const at = path.relative(root, folder).split(path.sep).join("/");
  return {
    specifier: workspaceSpecifier(catalog),
    workspace: { path: at, name: path.basename(folder) },
  };
}

/**
 * Every file `host` is generated with in `folder`, its package named for the folder. A
 * standalone host installs the package at `copypaste`, the generator's own version unless given
 * (a packed tarball's `file:` path, to test that one).
 */
export function planOfHost(
  folder: string,
  host: HostSpec,
  copypaste: string = generator.version,
): HostPlan {
  return planHost(host, { name: path.basename(folder), ...placed(host, folder, copypaste) });
}
