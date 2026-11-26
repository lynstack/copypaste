import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { repoFile, ROOT, rootInputs, turboConfig } from "./repo-file.ts";

const tasks = (inputs: string[]) => ({
  test: { inputs },
  "test:coverage": { inputs },
  check: { inputs },
});

describe("repoFile", () => {
  it("reads a file turbo.json's test tasks hash, and refuses one they don't", () => {
    expect(repoFile(".nvmrc")).toMatch(/^\d+\n$/);
    expect(repoFile("docs/README.md")).toMatch(/^# /);
    expect(() => repoFile("knip.json")).toThrow(
      "knip.json isn't among the root inputs of turbo.json's test tasks",
    );
  });
});

describe("rootInputs", () => {
  it("takes the global dependencies and the test tasks' root inputs, not a package's own", () => {
    const turbo = {
      globalDependencies: [".nvmrc"],
      tasks: tasks(["$TURBO_DEFAULT$", "$TURBO_ROOT$/docs/**", "src/**"]),
    };
    expect(rootInputs(turbo)).toEqual([".nvmrc", "docs/**"]);
  });

  it.each(["test:coverage", "check"] as const)("refuses %s listing other root inputs", (task) => {
    const turbo = { tasks: { ...tasks(["$TURBO_ROOT$/docs/**"]), [task]: { inputs: [] } } };
    expect(() => rootInputs(turbo)).toThrow(
      `turbo.json's ${task} names other root inputs than test`,
    );
  });

  it("names no file git ignores, which would change the hash on every run", () => {
    // Git's own globbing, as turbo's, takes in dot folders (.local, .turbo), which Node's skips.
    // One call for every input: each call walks the whole working tree.
    const pathspecs = rootInputs(turboConfig()).map((input) => `:(glob)${input}`);
    const ignored = execFileSync(
      "git",
      ["ls-files", "--others", "--ignored", "--exclude-standard", "--", ...pathspecs],
      { cwd: ROOT, encoding: "utf8" },
    )
      .split("\n")
      .filter(Boolean);
    expect(ignored).toEqual([]);
  });
});
