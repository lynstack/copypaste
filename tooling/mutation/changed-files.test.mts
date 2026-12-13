import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { changedSince, isMutated } from "./changed-files.mts";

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

describe("isMutated", () => {
  it.each([
    ["packages/core/src/clip/access.ts", true],
    ["packages/react/src/app/layout/site-chrome.tsx", true],
    ["tooling/mutation/mutate-changed.mts", true],
    ["packages/react/src/shared/i18n/locale.ts", true],
    ["packages/core/src/clip/access.test.ts", false],
    ["apps/host-next/e2e/clip.spec.ts", false],
    ["packages/db/src/queries.contract.ts", false],
    ["packages/db/src/queries.integration.ts", false],
    ["packages/react/src/env.d.ts", false],
    ["packages/protocol/src/api.types.ts", false],
    ["packages/next/next.config.mts", false],
    ["packages/server/src/test/fake-db.ts", false],
    ["packages/server/test-site/test-site.ts", false],
    ["tooling/eslint-config/lint-fixtures/module.ts", false],
    ["packages/create-copypaste/templates/framework/next/proxy.ts", false],
    ["packages/protocol/cases/change-case-parts.ts", false],
    ["packages/protocol/src/topic-cases.ts", false],
    ["packages/core/src/clip/live-file-cases.ts", false],
    ["packages/react/src/shared/i18n/messages/en/clip.ts", false],
    ["packages/react/src/shared/i18n/messages/vi/site.ts", false],
    ["README.md", false],
  ])("%s: %s", (file, mutated) => {
    expect(isMutated(file)).toBe(mutated);
  });
});
