import { execFileSync } from "node:child_process";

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
