import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { repoFile } from "@copypaste/vitest-config";

/** The workspace's `packages/` folder. */
export const PACKAGES = path.join(import.meta.dirname, "../../../packages");

/** Packages that run as programs of their own (a CLI), never inside a host's app. */
export const PROGRAMS = ["cli"];

/** The package published for a host to install, which builds in every other library here. */
export const PUBLISHED = "copypaste";

/** The folder name of each package in `packages/`, programs included. */
export const packageNames = readdirSync(PACKAGES).filter((name) =>
  existsSync(path.join(PACKAGES, name, "package.json")),
);

export type Manifest = {
  exports?: string | Record<string, unknown>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  /** The npm packages a build put in `dist/`, by version: tsdown writes it. */
  inlinedDependencies?: Record<string, string>;
  publishConfig?: { exports?: Record<string, string> };
};

/** `packages/<name>/package.json`, read through `repoFile`. */
export const manifest = (name: string): Manifest =>
  JSON.parse(repoFile(`packages/${name}/package.json`)) as Manifest;
