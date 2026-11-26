import { describe, expect, it } from "vitest";
import { manifest, packageNames, PROGRAMS } from "./workspace-packages";

// AGENTS.md: a package exports by group, one subpath each, never a root that loads them all,
// nor a pattern that makes every internal folder public.
describe.each(packageNames.filter((name) => !PROGRAMS.includes(name)))("packages/%s", (name) => {
  it("exports subpaths only, no root", () => {
    const { exports } = manifest(name);
    expect(typeof exports).toBe("object");
    expect(Object.keys(exports ?? {}).filter((subpath) => !subpath.startsWith("./"))).toEqual([]);
    expect(Object.keys(exports ?? {})).not.toContain(".");
  });

  it("names each subpath it exports, none by a pattern", () => {
    const { exports } = manifest(name);
    expect(Object.keys(exports ?? {}).filter((subpath) => subpath.includes("*"))).toEqual([]);
  });
});
