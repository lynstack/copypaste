// `pnpm release:pack <tag> <folder>`: what .github/workflows/release.yml publishes, in a new
// `folder`: each package's tarball; packages.txt, a line `name@version tarball` for each in the
// order they are published; and notes.md, the GitHub release's. Fails unless every package is at
// the tag's version and RELEASED_MIGRATIONS lists every migration.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { packPackage, repo, run } from "@copypaste/e2e/pack-package";
import { RELEASED_PACKAGES, releasedVersion, releaseNotes } from "./release-notes.mts";

const [tag, given] = process.argv.slice(2);
if (tag === undefined || given === undefined) {
  throw new Error("Usage: pack-release.mts <tag> <folder>");
}
const folder = path.resolve(given);

const packages = RELEASED_PACKAGES.map((name) => {
  const read = (file: string) => readFileSync(path.join(repo, "packages", name, file), "utf8");
  const manifest = JSON.parse(read("package.json")) as { name: string; version: string };
  return { folder: name, ...manifest, changelog: read("CHANGELOG.md") };
});
const version = releasedVersion(tag, packages);
const notes = releaseNotes(version, packages);
run("pnpm", ["--filter", "@copypaste/db", "check:release"], repo);

mkdirSync(folder);
const lines = packages.map((released) => {
  const tarball = packPackage(released.folder, path.join(folder, released.folder));
  const file = path.basename(tarball);
  renameSync(tarball, path.join(folder, file));
  return `${released.name}@${version} ${file}\n`;
});
writeFileSync(path.join(folder, "packages.txt"), lines.join(""));
writeFileSync(path.join(folder, "notes.md"), notes);
