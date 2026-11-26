import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { changedSince } from "./changed-files.mts";

const repos: string[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) rmSync(repo, { recursive: true, force: true });
});

/**
 * A repository whose branch `work` forked from `main`, after which each gained a commit: `work`
 * changed `branch.ts` and deleted `gone.ts`, `main` changed `upstream.ts`.
 */
function forkedRepo(): string {
  const repo = mkdtempSync(path.join(tmpdir(), "changed-files-"));
  repos.push(repo);
  const git = (...args: string[]) => {
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo });
  };
  const write = (file: string, text: string) => writeFileSync(path.join(repo, file), text);
  git("init", "--quiet", "--initial-branch=main");
  for (const file of ["branch.ts", "upstream.ts", "gone.ts", "edited.ts"]) write(file, "1");
  write(".gitignore", "ignored.ts\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "start");
  git("switch", "--quiet", "-c", "work");
  write("branch.ts", "2");
  unlinkSync(path.join(repo, "gone.ts"));
  git("commit", "--quiet", "-am", "work");
  git("switch", "--quiet", "main");
  write("upstream.ts", "2");
  git("commit", "--quiet", "-am", "upstream");
  git("switch", "--quiet", "work");
  return repo;
}

describe("changedSince", () => {
  it("takes what the branch changed, committed or not, and new files, not what base gained", () => {
    const repo = forkedRepo();
    writeFileSync(path.join(repo, "edited.ts"), "2");
    writeFileSync(path.join(repo, "new.ts"), "1");
    writeFileSync(path.join(repo, "ignored.ts"), "1");
    expect(changedSince("main", repo).sort()).toEqual(["branch.ts", "edited.ts", "new.ts"]);
  });
});
