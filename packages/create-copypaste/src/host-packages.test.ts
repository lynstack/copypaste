import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import generator from "../package.json" with { type: "json" };
import {
  DB_PACKAGES,
  FRAMEWORK_PACKAGES,
  HOST_PACKAGE_VERSIONS,
  PINNED_PNPM,
  PUBLISHED_PACKAGE,
  REALTIME_PACKAGES,
  RUNTIME_PACKAGES,
  STORAGE_PACKAGES,
} from "./host-packages.ts";
import { workspaceCatalog } from "./specifiers.ts";

const EVERY_NEED = [
  FRAMEWORK_PACKAGES,
  RUNTIME_PACKAGES,
  DB_PACKAGES,
  STORAGE_PACKAGES,
  REALTIME_PACKAGES,
].flatMap((needs) => Object.values(needs));

describe("the packages a host installs", () => {
  it("are at the catalog's version where the workspace's catalog holds them", () => {
    const catalog = workspaceCatalog(repoFile("pnpm-workspace.yaml"));
    const inCatalog = Object.entries(HOST_PACKAGE_VERSIONS).filter(([name]) => catalog.has(name));
    // Those of the catalog's a host installs, so the check below compares something.
    expect(inCatalog.map(([name]) => name)).toContain("postgres");
    for (const [name, version] of inCatalog) {
      expect([name, version]).toEqual([name, catalog.get(name)]);
    }
  });

  it("each has a version and is needed by some choice", () => {
    const needed = new Set(
      EVERY_NEED.flatMap((need) => [...(need.dependencies ?? []), ...(need.devDependencies ?? [])]),
    );
    expect([...needed].sort()).toEqual(
      [PUBLISHED_PACKAGE, ...Object.keys(HOST_PACKAGE_VERSIONS)].sort(),
    );
  });

  it("pin, on pnpm, the workspace's own pnpm", () => {
    const root = JSON.parse(repoFile("package.json")) as { packageManager: string };
    expect(PINNED_PNPM).toBe(root.packageManager);
  });

  it("include the package at the generator's own version, which goes with it", () => {
    const published = JSON.parse(repoFile("packages/copypaste/package.json")) as {
      version: string;
    };
    expect(generator.version).toBe(published.version);
  });
});
