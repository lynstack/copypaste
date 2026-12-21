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

/** Whether the caret range `range` (`^1.2.3`, or several joined by `||`) admits `version`. */
function admits(range: string, version: string): boolean {
  const parts = (text: string) => text.replace(/^\^/, "").split(".").map(Number);
  const [major = 0, minor = 0, patch = 0] = parts(version);
  return range.split("||").some((caret) => {
    const [fromMajor = 0, fromMinor = 0, fromPatch = 0] = parts(caret.trim());
    if (major !== fromMajor) return false;
    // Below 1.0.0 a caret holds the minor too.
    if (major === 0) return minor === fromMinor && patch >= fromPatch;
    return minor > fromMinor || (minor === fromMinor && patch >= fromPatch);
  });
}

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

  it("are each at a version the published package takes as its peer, or npm refuses the install", () => {
    const { peerDependencies } = JSON.parse(repoFile("packages/copypaste/package.json")) as {
      peerDependencies: Record<string, string>;
    };
    const peers = Object.entries(HOST_PACKAGE_VERSIONS).filter(
      ([name]) => name in peerDependencies,
    );
    expect(peers.map(([name]) => name)).toContain("@opentelemetry/exporter-trace-otlp-proto");
    for (const [name, version] of peers) {
      const range = peerDependencies[name] ?? "";
      expect([name, version, admits(range, version)]).toEqual([name, version, true]);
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
