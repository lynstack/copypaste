import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, onTestFinished } from "vitest";

const PACKAGE = path.join(import.meta.dirname, "..");
const { version } = JSON.parse(readFileSync(path.join(PACKAGE, "package.json"), "utf8")) as {
  version: string;
};
/** The file `pnpm pack` names the tarball of this package's version. */
const TARBALL = `lynstack-copypaste-${version}.tgz`;

/** The manifest of this package as `pnpm pack` writes it into the tarball, which npm serves. */
function packedManifest(): Record<string, unknown> {
  const folder = mkdtempSync(path.join(tmpdir(), "copypaste-pack-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  execFileSync("pnpm", ["pack", "--pack-destination", folder], { cwd: PACKAGE, stdio: "pipe" });
  const tarball = path.join(folder, TARBALL);
  const json = execFileSync("tar", ["-xzOf", tarball, "package/package.json"], {
    encoding: "utf8",
  });
  return JSON.parse(json) as Record<string, unknown>;
}

it("is packed with no devDependencies, naming no package of the workspace's", () => {
  const manifest = packedManifest();
  expect(manifest.devDependencies).toBeUndefined();
  expect(JSON.stringify(manifest)).not.toContain("@copypaste/");
  expect(manifest.name).toBe("@lynstack/copypaste");
});
