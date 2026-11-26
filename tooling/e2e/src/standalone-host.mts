// What a host outside the workspace is made with: @lynstack/copypaste and its generator,
// @lynstack/create-copypaste, packed as `pnpm publish` would ship them, the generator installed
// from its tarball by npm and writing a project of its own on the package's.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

export const repo = path.join(import.meta.dirname, "../../..");

export function run(command: string, args: readonly string[], cwd: string) {
  execFileSync(command, [...args], { cwd, stdio: "inherit" });
}

/** Builds the package in `packages/<name>` and packs it into `folder`; returns its tarball. */
function pack(name: string, folder: string): string {
  const packed = path.join(repo, "packages", name);
  mkdirSync(folder, { recursive: true });
  run("pnpm", ["build"], packed);
  run("pnpm", ["pack", "--pack-destination", folder], packed);
  const tarball = readdirSync(folder).find((file) => file.endsWith(".tgz"));
  if (tarball === undefined) throw new Error(`pnpm pack wrote no tarball of ${name}`);
  return path.join(folder, tarball);
}

/** Builds @lynstack/copypaste and packs it below `folder`; returns the tarball's path. */
export const packCopypaste = (folder: string): string =>
  pack("copypaste", path.join(folder, "packs", "copypaste"));

/**
 * Packs @lynstack/create-copypaste below `folder` and installs it there from its tarball, as
 * `npm create` would; returns its bin.
 */
export function installGenerator(folder: string): string {
  const tarball = pack("create-copypaste", path.join(folder, "packs", "create-copypaste"));
  const installed = path.join(folder, "generator");
  mkdirSync(installed, { recursive: true });
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", tarball], installed);
  return path.join(installed, "node_modules", ".bin", "create-copypaste");
}
