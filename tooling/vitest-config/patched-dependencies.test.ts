import { describe, expect, it } from "vitest";
import { patchedDependencies } from "./patched-dependencies.ts";

/** A workspace file whose `patchedDependencies` holds `entries`, between two other keys. */
const workspace = (...entries: string[]) =>
  [
    "catalog:",
    '  "@scope/kept-out": 1.0.0',
    "",
    "patchedDependencies:",
    ...entries,
    "",
    "permissions:",
    '  "@scope/after@2.0.0": true',
  ].join("\n");

describe("patchedDependencies", () => {
  it.each([
    ['  "@supabase/phoenix@0.4.5": p.patch', { name: "@supabase/phoenix", version: "0.4.5" }],
    ["  left-pad@1.3.0-rc.1: p.patch", { name: "left-pad", version: "1.3.0-rc.1" }],
    ['  "@scope/any": p.patch', { name: "@scope/any", version: undefined }],
    ["  left-pad: p.patch", { name: "left-pad", version: undefined }],
  ])("reads %s", (entry, patched) => {
    expect(patchedDependencies(workspace(entry))).toEqual([patched]);
  });

  it.each([
    [
      '  "@scope/name@^1.2.0": p.patch',
      "@scope/name is patched for a range, ^1.2.0, not one version",
    ],
    ["  left-pad@1.x: p.patch", "left-pad is patched for a range, 1.x, not one version"],
    ['  "": p.patch', `Can't read the patched dependency """: p.patch"`],
  ])("refuses %s", (entry, message) => {
    expect(() => patchedDependencies(workspace(entry))).toThrow(message);
  });

  it("reads none from a workspace that patches nothing", () => {
    expect(patchedDependencies("packages:\n  - apps/*\n")).toEqual([]);
  });

  it("reads this workspace's file by default", () => {
    expect(patchedDependencies()).toEqual([{ name: "@supabase/phoenix", version: "0.4.5" }]);
  });
});
