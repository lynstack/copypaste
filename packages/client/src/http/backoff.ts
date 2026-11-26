/**
 * Milliseconds to wait before retry number `attempt` (0 for the first): doubling from `baseMs`
 * up to `maxMs`, at a random point in the upper half, so clients that failed together don't
 * all retry together.
 */
export function backoffDelay(
  attempt: number,
  { baseMs, maxMs }: { baseMs: number; maxMs: number },
  random: () => number = Math.random,
): number {
  const ceiling = Math.min(maxMs, baseMs * 2 ** attempt);
  return ceiling / 2 + (random() * ceiling) / 2;
}
