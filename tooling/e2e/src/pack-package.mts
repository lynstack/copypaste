// Packs a published package as `pnpm publish` would ship it: what a host outside the workspace is
// tested on, and what a release sends to npm (tooling/release).
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

export const repo = path.join(import.meta.dirname, "../../..");

export function run(command: string, args: readonly string[], cwd: string) {
  execFileSync(command, [...args], { cwd, stdio: "inherit" });
}

/** Builds the package in `packages/<name>` and packs it into `folder`; returns its tarball. */
export function packPackage(name: string, folder: string): string {
  const packed = path.join(repo, "packages", name);
  mkdirSync(folder, { recursive: true });
  run("pnpm", ["build"], packed);
  run("pnpm", ["pack", "--pack-destination", folder], packed);
  const tarball = readdirSync(folder).find((file) => file.endsWith(".tgz"));
  if (tarball === undefined) throw new Error(`pnpm pack wrote no tarball of ${name}`);
  return path.join(folder, tarball);
}
