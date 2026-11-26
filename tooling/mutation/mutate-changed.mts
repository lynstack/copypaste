// Runs Stryker on the source files given (paths from the repository's root), or else on those a
// change since `--base` (default `origin/main`) touches, committed or not (`changedSince`): in any
// workspace package, without its tests, test doubles, configs and generated types. Each package's
// files run in that package, with its tests; a package that runs none is named, not skipped.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { changedSince } from "./changed-files.mts";

const root = path.join(import.meta.dirname, "../..");

const SOURCE = /\.(?:tsx?|mts|mjs)$/;
// Tests, the doubles and helpers they share (in `test/`, `tests/`, `testing/`, `integration/`),
// configs and generated types.
const NOT_MUTATED =
  /(\.(?:test|spec|contract|integration)\.(?:tsx?|mts|mjs)|\.d\.ts|\.types\.ts|\.config\.m?[tj]s)$|(?:^|\/)(?:test|tests|testing|integration|e2e|node_modules)\//;

/** The folder of the workspace package that holds `file`, from the root; null for the root's. */
function packageOf(file: string): string | null {
  for (let dir = path.dirname(file); dir !== "."; dir = path.dirname(dir)) {
    if (existsSync(path.join(root, dir, "package.json"))) return dir;
  }
  return null;
}

/** Whether the package at `pkg` has tests for Stryker to run. */
const runsTests = (pkg: string) => {
  const manifest = JSON.parse(readFileSync(path.join(root, pkg, "package.json"), "utf8")) as {
    scripts?: Record<string, string>;
  };
  return manifest.scripts?.test !== undefined;
};

const { values, positionals: given } = parseArgs({
  options: { base: { type: "string", default: "origin/main" } },
  allowPositionals: true,
});
const changed = given.length > 0 ? given : changedSince(values.base, root);

const byPackage = new Map<string, string[]>();
const untested: string[] = [];
for (const file of new Set(changed)) {
  if (!SOURCE.test(file) || NOT_MUTATED.test(file)) continue;
  const pkg = packageOf(file);
  if (pkg === null || !runsTests(pkg)) {
    untested.push(file);
    continue;
  }
  byPackage.set(pkg, [...(byPackage.get(pkg) ?? []), path.relative(pkg, file)]);
}

if (untested.length > 0) {
  process.stdout.write(`Not mutated, in no package that runs tests:\n${untested.join("\n")}\n`);
}
if (byPackage.size === 0) {
  process.stdout.write(`No source file of a tested package changed since ${values.base}.\n`);
  process.exit(0);
}
const stryker = path.join(root, "node_modules/.bin/stryker");
const config = path.join(root, "stryker.config.mjs");
for (const [pkg, files] of byPackage) {
  process.stdout.write(`Mutating ${files.length} file(s) of ${pkg}:\n${files.join("\n")}\n`);
  execFileSync(stryker, ["run", config, "--mutate", files.join(",")], {
    cwd: path.join(root, pkg),
    stdio: "inherit",
  });
}
