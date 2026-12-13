import { execFileSync } from "node:child_process";

const SOURCE = /\.(?:tsx?|mts|mjs)$/;
// Tests, the doubles, fixtures and helpers they share (in `test/`, `tests/`, `testing/`,
// `integration/`, `test-site/`, `lint-fixtures/`), the case tables several suites run (`cases/`,
// `*-cases.ts`), configs and generated types. The generator's
// templates too: `apps/host-next` tests its copies, so no test of their own package runs them.
// And the word catalogs: a mutant there changes a word, not logic, and each is static
// (module-level), so it reruns every test of its package.
const NOT_MUTATED =
  /(\.(?:test|spec|contract|integration)\.(?:tsx?|mts|mjs)|\.d\.ts|\.types\.ts|-cases\.ts|\.config\.m?[tj]s)$|(?:^|\/)(?:test|tests|testing|integration|e2e|test-site|lint-fixtures|cases|templates|node_modules|i18n\/messages)\//;

/**
 * Whether Stryker mutates `file`: source that is no test, double, fixture, case table, config,
 * type, template or catalog.
 */
export const isMutated = (file: string) => SOURCE.test(file) && !NOT_MUTATED.test(file);

/**
 * The files of the git repository at `cwd` that a change since `base` touches, by their paths
 * from its root: those changed between where HEAD forked from `base` (their merge base) and the
 * working tree, committed or not, and new files git doesn't ignore. A file the change deletes
 * is left out, and so is what `base` gained after the fork.
 */
export function changedSince(base: string, cwd: string): string[] {
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8", cwd }).split("\n").filter(Boolean);
  const [fork = base] = git("merge-base", "HEAD", base);
  return [
    ...git("diff", "--name-only", "--diff-filter=d", fork),
    ...git("ls-files", "--others", "--exclude-standard"),
  ];
}
