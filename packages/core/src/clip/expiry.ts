import type { Lifetime } from "../limits/index.ts";

const MINUTE_MS = 60_000;

/**
 * Expiry for a clip created now with `lifetime`; null when it is kept while in use, whose expiry
 * the database sets (`keep_while_used`).
 */
export function initialExpiry(lifetime: Lifetime, now = Date.now()): string | null {
  if (lifetime === null) return null;
  return new Date(now + lifetime * MINUTE_MS).toISOString();
}

/**
 * Adds `minutes` to the later of the expiry and now, capped at `longestMinutes` from now (the
 * site's `longestLifetime`), never earlier than it was: a site that offers less since leaves a
 * longer expiry as it is. Shared by the server and the client's optimistic update so both agree.
 */
export function extendedExpiry(
  currentIso: string,
  minutes: number,
  longestMinutes: number,
  now = Date.now(),
): string {
  const base = Math.max(now, new Date(currentIso).getTime());
  const capped = Math.min(base + minutes * MINUTE_MS, now + longestMinutes * MINUTE_MS);
  return new Date(Math.max(base, capped)).toISOString();
}

/** Whether a clip with this expiry is past it. */
export function isExpired(expiresAt: string, now = Date.now()): boolean {
  return new Date(expiresAt).getTime() <= now;
}
