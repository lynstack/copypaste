import { tmpdir } from "node:os";
import path from "node:path";

const repo = path.join(import.meta.dirname, "../../..");

/**
 * Where `published-host.mts` makes the published host: outside the repository, so no import can
 * resolve from the workspace's node_modules.
 */
export const PUBLISHED_HOST_ROOT = path.join(tmpdir(), "copypaste-published-host");

/** Each host's folder (`E2E_HOST`), where its build under test is made and served. */
export const HOST_DIRS = {
  workspace: path.join(repo, "apps/host-next"),
  published: path.join(PUBLISHED_HOST_ROOT, "published-host"),
} as const;
