import type { DbDriverName, StorageDriverName } from "@copypaste/config/define";
import type { PackageManager } from "@copypaste/config/variables";
import type { RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";

/** The frameworks a host can be written for. */
export const FRAMEWORKS = ["next"] as const;

/** Where a host runs: Vercel's functions, or a Node server of its own (a container, a VM). */
export const RUNTIMES = ["vercel", "node"] as const;

export type Framework = (typeof FRAMEWORKS)[number];
export type Runtime = (typeof RUNTIMES)[number];

/** One or more of `T`, each named once (`planHost` refuses one named twice). */
type SomeOf<T> = readonly [T, ...T[]];

/**
 * What a host is made of. A driver axis takes a set: a host installs every driver it names and
 * its settings pick one (the reference host installs them all, to run on either local stack).
 * `storage` may name none: the host then takes no files (`NO_FILE_STORE`); and `realtime`
 * none: it then runs without live sync (`NO_LIVE_SYNC`).
 */
export type HostSelection = {
  framework: Framework;
  runtimes: SomeOf<Runtime>;
  db: SomeOf<DbDriverName>;
  storage: readonly StorageDriverName[];
  realtime: readonly RealtimeDriverName[];
};

/** A project of its own, installing the published package with `packageManager`. */
export type StandaloneSpec = {
  placement: "standalone";
  selection: HostSelection;
  packageManager: PackageManager;
};

/**
 * A host in this repository's workspace, on the packages' sources, installed with pnpm, the
 * workspace's. `package` adds fields, scripts and dependencies to the package.json generated,
 * never changing one it writes.
 */
export type WorkspaceSpec = {
  placement: "workspace";
  selection: HostSelection;
  package: Readonly<Record<string, unknown>>;
};

/** A host to write: what it is made of, and where its folder sits. */
export type HostSpec = StandaloneSpec | WorkspaceSpec;

export type Placement = HostSpec["placement"];

/** What installs `host` and runs its scripts: the one it names; pnpm in the workspace. */
export const packageManagerOf = (host: HostSpec): PackageManager =>
  host.placement === "workspace" ? "pnpm" : host.packageManager;
