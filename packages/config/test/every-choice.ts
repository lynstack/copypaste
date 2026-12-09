import { REALTIME_DRIVERS } from "@copypaste/protocol/realtime-drivers";
import { DB_DRIVERS } from "../src/db-settings.ts";
import { STORAGE_DRIVERS } from "../src/storage-settings.ts";
import type { HostChoices } from "../src/variables/index.ts";

/** Every non-empty subset of `names`, each in `names`' order. */
function subsets<N>(names: readonly N[]): N[][] {
  const all = names.reduce<N[][]>(
    (sets, name) => [...sets, ...sets.map((set) => [...set, name])],
    [[]],
  );
  return all.filter((set) => set.length > 0);
}

/** Where a host sits and how it runs its scripts: a host in the workspace takes pnpm. */
const PLACES = [
  { workspace: true, packageManager: "pnpm" },
  { workspace: false, packageManager: "npm" },
  { workspace: false, packageManager: "pnpm" },
] as const;

/**
 * Every host's choices: each set of drivers of each axis, no storage driver (a host without
 * files) and no realtime driver (a host without live sync), in each place.
 */
export const EVERY_CHOICE: HostChoices[] = subsets(DB_DRIVERS).flatMap((db) =>
  [[], ...subsets(STORAGE_DRIVERS)].flatMap((storage) =>
    [[], ...subsets(REALTIME_DRIVERS)].flatMap((realtime) =>
      PLACES.map((place) => ({ db, storage, realtime, ...place })),
    ),
  ),
);
