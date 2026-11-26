/** The current time for a file name, e.g. "2026-03-04T05-06-07" (UTC). */
export function fileStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}
