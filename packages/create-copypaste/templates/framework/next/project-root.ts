// The folder this host's dependencies install in: the nearest at or above it holding a lockfile,
// as Next.js finds it. A host in a monorepo traces the workspace's packages from there, and its
// standalone server sits at the host's own path inside the output.
import { existsSync } from "node:fs";
import path from "node:path";

const LOCKFILES = ["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb"];

const hostFolder = import.meta.dirname;

function nearestWithLockfile(folder: string): string {
  for (let at = folder; ; at = path.dirname(at)) {
    if (LOCKFILES.some((name) => existsSync(path.join(at, name)))) return at;
    // None installed yet: the host's own folder, as a project of its own.
    if (path.dirname(at) === at) return folder;
  }
}

/** The project's root: the monorepo's for a host in one, else the host's folder. */
export const projectRoot = nearestWithLockfile(hostFolder);

/** Where the host sits in the project, which is where its standalone server is in the output. */
export const hostPath = path.relative(projectRoot, hostFolder);
