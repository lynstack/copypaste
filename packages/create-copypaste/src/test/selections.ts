import { DB_DRIVERS, STORAGE_DRIVERS } from "@copypaste/config/define";
import type { PackageManager } from "@copypaste/config/variables";
import { REALTIME_DRIVERS } from "@copypaste/protocol/realtime-drivers";
import {
  FRAMEWORKS,
  RUNTIMES,
  type HostSelection,
  type HostSpec,
  type Placement,
  type StandaloneSpec,
  type WorkspaceSpec,
} from "../selection.ts";

const isSome = <N>(set: N[]): set is [N, ...N[]] => set.length > 0;

/** Every non-empty subset of `names`, each in `names`' order. */
function subsets<N>(names: readonly N[]): [N, ...N[]][] {
  const all = names.reduce<N[][]>(
    (sets, name) => [...sets, ...sets.map((set) => [...set, name])],
    [[]],
  );
  return all.filter(isSome);
}

/**
 * Every selection the axes allow: each framework with each subset of every other axis, no
 * storage driver and no realtime driver.
 */
export const EVERY_SELECTION: HostSelection[] = FRAMEWORKS.flatMap((framework) =>
  subsets(RUNTIMES).flatMap((runtimes) =>
    subsets(DB_DRIVERS).flatMap((db) =>
      // No storage driver too: a host without files.
      [[], ...subsets(STORAGE_DRIVERS)].flatMap((storage) =>
        // No realtime driver too: a host without live sync.
        [[], ...subsets(REALTIME_DRIVERS)].map((realtime) => ({
          framework,
          runtimes,
          db,
          storage,
          realtime,
        })),
      ),
    ),
  ),
);

/** A selection of one choice per axis: the first of each. */
export const ONE_EACH: HostSelection = {
  framework: "next",
  runtimes: ["vercel"],
  db: ["postgrest"],
  storage: ["s3"],
  realtime: ["supabase"],
};

/** A project of its own made of `selection`, installed with `packageManager`. */
export const standaloneHost = (
  selection: HostSelection,
  packageManager: PackageManager = "npm",
): StandaloneSpec => ({ placement: "standalone", selection, packageManager });

/** A host in the workspace made of `selection`, adding `overlay` to its package.json. */
export const workspaceHost = (
  selection: HostSelection,
  overlay: WorkspaceSpec["package"] = {},
): WorkspaceSpec => ({ placement: "workspace", selection, package: overlay });

/** A host made of `selection` at `placement`, as the fixtures above make each. */
export const hostAt = (placement: Placement, selection: HostSelection): HostSpec =>
  placement === "workspace" ? workspaceHost(selection) : standaloneHost(selection);

/** Names every package at the version "<name>@test", so a test can tell which was asked for. */
export const TEST_SPECIFIER = (name: string) => `${name}@test`;
