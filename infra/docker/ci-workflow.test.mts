import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";

/** Each workflow, and whether it checks the repository out (an action of ours is run after). */
const FILES = [
  { path: ".github/workflows/ci.yml", checksOut: true },
  { path: ".github/workflows/release.yml", checksOut: true },
  { path: ".github/actions/realtime-image/action.yml", checksOut: false },
];

describe.each(FILES)("$path", ({ path, checksOut }) => {
  const file = repoFile(path);

  it("pins each action to a commit, its release named beside it, or is one of the repo's", () => {
    const uses = [...file.matchAll(/^\s*(?:- )?uses: (.+)$/gm)].map((match) => match[1] ?? "");
    expect(uses).not.toEqual([]);
    const pinned = /^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/;
    const ours = /^\.\/\.github\/(?:actions\/[\w-]+|workflows\/[\w-]+\.yml)$/;
    expect(uses.filter((use) => !pinned.test(use) && !ours.test(use))).toEqual([]);
  });

  it("leaves no token in .git/config after a checkout, for no later step to read", () => {
    const checkouts = file
      .split(/^\s*- uses: /m)
      .filter((step) => step.startsWith("actions/checkout@"));
    expect(checkouts.length > 0).toBe(checksOut);
    for (const step of checkouts) expect(step).toContain("with: { persist-credentials: false }");
  });
});
