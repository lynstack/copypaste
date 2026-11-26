/** A version of a clip, the clip named by when it was created. */
export type ClipVersion = { version: number; createdAt: string };

/**
 * How one clip version stands to another: an earlier or later version of the same clip, or of a
 * clip created before or after it; "unordered" for two clips created within one millisecond.
 */
export type ClipOrder = "older" | "same" | "newer" | "unordered";

/**
 * Whether the clip created at `a` was made before the one created at `b`, both ISO timestamps.
 * To the millisecond: of two clips made within one, neither is before the other.
 */
export function createdBefore(a: string, b: string): boolean {
  // Compared as instants: Postgres writes as many fractional digits as it needs.
  return Date.parse(a) < Date.parse(b);
}

/**
 * How `a` stands to `b` (`ClipOrder`): by version within one clip, else by when each clip was
 * created, whatever their versions, as a clip made again under the name starts over.
 */
export function compareClipVersions(a: ClipVersion, b: ClipVersion): ClipOrder {
  if (a.createdAt === b.createdAt) {
    if (a.version === b.version) return "same";
    return a.version < b.version ? "older" : "newer";
  }
  if (createdBefore(a.createdAt, b.createdAt)) return "older";
  return createdBefore(b.createdAt, a.createdAt) ? "newer" : "unordered";
}

/**
 * Whether `next` is the version right after `prev`, of the same clip: nothing else was written
 * in between. False when `prev` names no clip (null).
 */
export function isNextVersion(
  next: ClipVersion,
  prev: { version: number; createdAt: string | null },
): boolean {
  return next.createdAt === prev.createdAt && next.version === prev.version + 1;
}

/**
 * Whether a setting seen at `version` of the clip made at `createdAt` is no older than `seen`
 * (null: none seen): of the same clip, at a version as late or later; else of a later clip.
 */
export function seenNoEarlier(
  seen: ClipVersion | null,
  createdAt: string,
  version: number,
): boolean {
  if (!seen) return true;
  const order = compareClipVersions({ createdAt, version }, seen);
  return order === "same" || order === "newer";
}
