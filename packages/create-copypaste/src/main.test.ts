import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const MAIN = path.join(import.meta.dirname, "main.mts");

let root = "";
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Runs the CLI in `root` with `args`, as npm would run it (no pnpm user agent). */
function cli(...args: string[]) {
  return spawnSync(process.execPath, [MAIN, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, npm_config_user_agent: "npm/11.6.0 node/v26" },
  });
}

describe("create-copypaste", () => {
  it("writes the host the flags name, the rest by default, and says what's next", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-copypaste-"));
    const run = cli("my-paste", "--yes", "--runtime", "node", "--realtime", "copypaste");
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("  cd my-paste\n  npm install\n");
    const folder = path.join(root, "my-paste");
    const readme = readFileSync(path.join(folder, "README.md"), "utf8");
    expect(readme).toContain("- Runs on: a Node server in Docker\n");
    expect(readme).toContain("- Database: Supabase's REST API\n");
    expect(readme).toContain("- Live sync: CopyPaste's realtime server");
    expect(readme).toContain("`npm run dev`");
    for (const file of ["package.json", "compose.yml", "realtime/compose.yml"]) {
      expect([file, existsSync(path.join(folder, file))]).toEqual([file, true]);
    }
  });

  it("refuses a folder that holds files, on stderr, failing", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-copypaste-"));
    expect(cli("one", "--yes").status).toBe(0);
    const again = cli("one", "--yes");
    expect(again.status).toBe(1);
    // The folder as the process sees it from its working folder: macOS's /var is /private/var.
    const folder = path.join(realpathSync(root), "one");
    expect(again.stderr).toBe(`${folder} isn't empty: name a new folder\n`);
  });
});
