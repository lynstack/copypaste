// What a host outside the workspace is made with: @lynstack/copypaste and its generator,
// @lynstack/create-copypaste, packed as `pnpm publish` would ship them, the generator installed
// from its tarball by npm and writing a project of its own on the package's.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { packPackage, run } from "./pack-package.mts";

/** Builds @lynstack/copypaste and packs it below `folder`; returns the tarball's path. */
export const packCopypaste = (folder: string): string =>
  packPackage("copypaste", path.join(folder, "packs", "copypaste"));

/**
 * Packs @lynstack/create-copypaste below `folder` and installs it there from its tarball, as
 * `npm create` would; returns its bin.
 */
export function installGenerator(folder: string): string {
  const tarball = packPackage("create-copypaste", path.join(folder, "packs", "create-copypaste"));
  const installed = path.join(folder, "generator");
  mkdirSync(installed, { recursive: true });
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", tarball], installed);
  return path.join(installed, "node_modules", ".bin", "create-copypaste");
}
