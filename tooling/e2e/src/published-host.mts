// `node published-host.mts build|start`: a host outside the workspace, as the generator writes a
// project of its own, on @lynstack/copypaste packed as `pnpm publish` would ship it and installed
// by npm, so an end-to-end suite checks the built dist/ and the generated host rather than the
// sources (E2E_HOST=published). `build` generates the reference host's choices, adds
// apps/host-next's own pages (a host's own, beside the app's), installs and builds it; `start`
// serves that build, on the environment it is given.
import { cpSync, rmSync } from "node:fs";
import path from "node:path";
import { createStandaloneReference } from "@lynstack/create-copypaste/reference-host";
import { PUBLISHED_HOST_ROOT, HOST_DIRS } from "./e2e-hosts.mts";
import { repo, run } from "./pack-package.mts";
import { packCopypaste } from "./standalone-host.mts";

const hostNext = path.join(repo, "apps/host-next");
const host = HOST_DIRS.published;

function build() {
  rmSync(PUBLISHED_HOST_ROOT, { recursive: true, force: true });
  const tarball = packCopypaste(PUBLISHED_HOST_ROOT);
  createStandaloneReference(host, `file:${tarball}`);
  cpSync(path.join(hostNext, "app/(host)"), path.join(host, "app/(host)"), { recursive: true });
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], host);
  run("npm", ["run", "build"], host);
}

function start() {
  run("npm", ["run", "start"], host);
}

const STEPS: Record<string, () => void> = { build, start };
const step = STEPS[process.argv[2] ?? ""];
if (step === undefined) throw new Error("Usage: published-host.mts build|start");
step();
