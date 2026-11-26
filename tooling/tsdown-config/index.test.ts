import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { patchedDependencies } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { BUILT_IN_NPM, builtInLicenses } from "./index.ts";

// This package's own folder, which installs realtime-js as @copypaste/realtime does,
// so turbo hashes its version into these tests.
const HERE = import.meta.dirname;

describe("BUILT_IN_NPM", () => {
  it("holds every package pnpm-workspace.yaml patches", () => {
    expect(patchedDependencies().filter(({ name }) => !BUILT_IN_NPM.includes(name))).toEqual([]);
  });
});

describe("builtInLicenses", () => {
  it("copies each built-in package's MIT license into a folder of its name", () => {
    const entries = builtInLicenses(HERE, "dist/vendor");
    expect(entries.map((entry) => [entry.to, path.basename(entry.from)])).toEqual([
      ["dist/vendor/@supabase/realtime-js", "LICENSE"],
      ["dist/vendor/@supabase/phoenix", "LICENSE.md"],
    ]);
    // The copy installed beside this package, not some other.
    expect(fileURLToPath(import.meta.resolve("@supabase/realtime-js"))).toContain(
      path.dirname(entries[0]?.from ?? ""),
    );
    for (const entry of entries) {
      expect(readFileSync(entry.from, "utf8")).toContain("Permission is hereby granted");
    }
  });

  it("refuses a package resolved from no folder given", () => {
    expect(() => builtInLicenses(HERE, "dist", ["@copypaste/not-installed"])).toThrow(
      `@copypaste/not-installed resolves from none of ${HERE}`,
    );
  });

  it("refuses a package that holds no license file", () => {
    expect(() => builtInLicenses(HERE, "dist", ["@copypaste/vitest-config"])).toThrow(
      "@copypaste/vitest-config holds no license file",
    );
  });
});
