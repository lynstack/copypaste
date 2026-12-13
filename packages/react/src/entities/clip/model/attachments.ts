import { splitByFileLimits } from "@copypaste/core/files";
import { takesFiles, type SiteLimits } from "@copypaste/core/limits";
import type { Message } from "#/shared/i18n";

/**
 * Splits files offered to a clip that holds `held` files (uploads included) into those that fit
 * the site's `limits` (`splitByFileLimits`) and a message naming what was skipped, or `null`
 * when nothing was. On a site that takes no files (`takesFiles`) none is admitted, and the
 * message says so alone. While the tab knows no limits, only empty files are skipped: the server
 * refuses the rest. `tooBigWhy` follows what it says of files too large: why they aren't sent
 * another way.
 */
export function admitFiles<T extends { name: string; size: number }>(
  files: T[],
  held: number,
  limits: Pick<SiteLimits, "maxFileBytes" | "maxFiles"> | null,
  tooBigWhy: Message | null = null,
): { admitted: T[]; problem: Message | null } {
  if (limits && !takesFiles(limits)) {
    return { admitted: [], problem: files.length > 0 ? (m) => m.files.filesOff : null };
  }
  const { admitted, empty, tooBig, overCount } = splitByFileLimits(files, held, limits);
  const problems: Message[] = [];
  const names = (list: T[]) => list.map((f) => f.name);
  if (empty.length > 0) problems.push((m) => m.files.skippedEmpty(names(empty)));
  if (tooBig.length > 0 && limits) {
    problems.push((m) => m.files.skippedTooBig(names(tooBig), limits.maxFileBytes));
    if (tooBigWhy) problems.push(tooBigWhy);
  }
  if (overCount > 0 && limits) {
    problems.push((m) => m.files.skippedOverLimit(overCount, limits.maxFiles));
  }
  if (problems.length === 0) return { admitted, problem: null };
  return { admitted, problem: (m) => problems.map((problem) => problem(m)).join(" ") };
}
