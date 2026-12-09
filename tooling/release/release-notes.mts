// What a release holds: the packages that share its version, and its notes from their changelogs.

/**
 * The folders in packages/ of the packages a release publishes to npm, in the order it publishes
 * them: the generator last, as the hosts it writes install `@lynstack/copypaste` at its version.
 */
export const RELEASED_PACKAGES = ["copypaste", "cli", "create-copypaste"] as const;

/** A released package, as the tagged commit holds it; `changelog` is its CHANGELOG.md's text. */
export type ReleasedPackage = { name: string; version: string; changelog: string };

/**
 * The version `tag` names (`0.2.0` of `v0.2.0`). Throws unless it is three numbers, and every
 * one of `packages` is at it.
 */
export function releasedVersion(tag: string, packages: readonly ReleasedPackage[]): string {
  const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
  if (version === undefined) throw new Error(`${tag} is not a release's tag, such as v0.2.0`);
  const others = packages.filter((released) => released.version !== version);
  if (others.length > 0) {
    const named = others.map((released) => `${released.name} at ${released.version}`);
    throw new Error(`${tag} is on a commit that holds ${named.join(", ")}`);
  }
  return version;
}

/**
 * What `changelog` says under `version`'s heading, as Changesets writes one; empty when it says
 * nothing there, null when it has no such heading.
 */
export function changesIn(changelog: string, version: string): string | null {
  const [, ...sections] = `\n${changelog}`.split(/\n## /);
  const section = sections.find((text) => text.split("\n", 1)[0] === version);
  return section === undefined ? null : section.slice(version.length).trim();
}

/**
 * The release's notes: each of `packages` that changed in `version`, under its name. Throws when
 * a changelog lacks the version, or none says anything of it.
 */
export function releaseNotes(version: string, packages: readonly ReleasedPackage[]): string {
  const parts = packages.flatMap(({ name, changelog }) => {
    const changes = changesIn(changelog, version);
    if (changes === null) throw new Error(`${name}'s CHANGELOG.md has no ${version}`);
    return changes === "" ? [] : [`## ${name}\n\n${changes}\n`];
  });
  if (parts.length === 0) throw new Error(`No CHANGELOG.md says what ${version} changes`);
  return parts.join("\n");
}
