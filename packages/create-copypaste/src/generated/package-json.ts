import {
  DB_PACKAGES,
  FRAMEWORK_PACKAGES,
  REALTIME_PACKAGES,
  RUNTIME_PACKAGES,
  STORAGE_PACKAGES,
  type HostPackage,
  type PackageNeeds,
} from "../host-packages.ts";
import type { HostSelection, WorkspaceSpec } from "../selection.ts";

/** The version specifier a host's package.json gives `name`, which depends on where it sits. */
export type Specifier = (name: HostPackage) => string;

/** The Node.js a host runs on: its scripts are TypeScript, which Node runs as it is. */
const NODE_ENGINE = ">=26";

/** The fields whose entries the generator writes and an overlay may add entries to. */
const ENTRY_FIELDS = ["scripts", "dependencies", "devDependencies"] as const;
type EntryField = (typeof ENTRY_FIELDS)[number];

const isEntryField = (field: string): field is EntryField =>
  (ENTRY_FIELDS as readonly string[]).includes(field);

/** Every axis's needs for `selection`, framework first. */
function needsOf(selection: HostSelection): PackageNeeds[] {
  return [
    FRAMEWORK_PACKAGES[selection.framework],
    ...selection.runtimes.map((runtime) => RUNTIME_PACKAGES[runtime]),
    ...selection.db.map((driver) => DB_PACKAGES[driver]),
    ...selection.storage.map((driver) => STORAGE_PACKAGES[driver]),
    ...selection.realtime.map((driver) => REALTIME_PACKAGES[driver]),
  ];
}

/** `entries` sorted by key, as package managers write dependencies. */
const sortedByKey = (entries: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1)));

/** The generated entries of each field, before the overlay's. */
function generatedEntries(selection: HostSelection, specifier: Specifier) {
  const needs = needsOf(selection);
  const versions = (names: HostPackage[]) =>
    Object.fromEntries([...new Set(names)].map((name) => [name, specifier(name)]));
  return {
    scripts: Object.fromEntries(needs.flatMap((need) => Object.entries(need.scripts ?? {}))),
    dependencies: versions(needs.flatMap((need) => need.dependencies ?? [])),
    devDependencies: versions(needs.flatMap((need) => need.devDependencies ?? [])),
  } satisfies Record<EntryField, Record<string, string>>;
}

/** `generated` and then `added`'s entries; throws, naming them, on keys both hold. */
function joined(generated: Record<string, unknown>, added: unknown, at: string) {
  if (added === undefined) return generated;
  if (typeof added !== "object" || added === null || Array.isArray(added)) {
    throw new Error(`${at} must be an object`);
  }
  const both = Object.keys(added).filter((key) => Object.hasOwn(generated, key));
  if (both.length > 0) {
    throw new Error(`${at} sets ${both.join(", ")}, which are generated`);
  }
  return { ...generated, ...added };
}

/**
 * package.json for a host named `name`: what its selection needs, the package manager it pins
 * (`pinned`, a `packageManager` field, or null to pin none), and what `overlay` adds, fields of
 * its own or entries of the scripts and dependencies. Throws when `overlay` would change a field
 * or an entry the generator writes.
 */
export function packageJson(
  name: string,
  selection: HostSelection,
  specifier: Specifier,
  overlay: WorkspaceSpec["package"],
  pinned: string | null = null,
): string {
  const generated = generatedEntries(selection, specifier);
  const ownFields = Object.fromEntries(
    Object.entries(overlay).filter(([field]) => !isEntryField(field)),
  );
  const head = joined({ name, version: "0.1.0", private: true }, ownFields, "package");
  for (const field of ["type", "engines", "packageManager"]) {
    if (Object.hasOwn(ownFields, field)) {
      throw new Error(`package sets ${field}, which is generated`);
    }
  }
  const manifest = {
    ...head,
    type: "module",
    scripts: joined(generated.scripts, overlay.scripts, "package.scripts"),
    dependencies: sortedByKey(
      joined(generated.dependencies, overlay.dependencies, "package.dependencies"),
    ),
    devDependencies: sortedByKey(
      joined(generated.devDependencies, overlay.devDependencies, "package.devDependencies"),
    ),
    engines: { node: NODE_ENGINE },
    ...(pinned === null ? {} : { packageManager: pinned }),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
