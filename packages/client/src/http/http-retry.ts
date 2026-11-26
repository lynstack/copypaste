/**
 * Whether a request that failed with `status` may succeed if sent again unchanged: it never
 * reached the server (0), timed out, was rate limited, or hit a server error.
 */
export function isTransientStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/** Milliseconds a `Retry-After` header asks to wait (delay-seconds or an HTTP date), or null. */
export function parseRetryAfter(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  if (/^\d+$/.test(header)) return Number(header) * 1000;
  // An HTTP date always ends in GMT; Date.parse alone accepts "-1" or "1.5" as dates.
  if (!header.endsWith(" GMT")) return null;
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}
