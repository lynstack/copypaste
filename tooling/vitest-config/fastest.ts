/** How many turns `fastestInTurn` runs each work. */
const RUNS = 5;

/**
 * The fastest of a few runs of `work` and of `baseline`, in ms, taken in turn, with what `work`'s
 * fastest run returned: to compare two works' times, as a loaded machine slows a single run but
 * rarely every one, and a load that starts between them slows both alike.
 */
export function fastestInTurn<T>(
  work: () => T,
  baseline: () => unknown,
): { ms: number; baselineMs: number; value: T } {
  const timed = <R>(run: () => R) => {
    const started = performance.now();
    const value = run();
    return { ms: performance.now() - started, value };
  };
  let fastest = timed(work);
  let baselineMs = timed(baseline).ms;
  for (let turn = 1; turn < RUNS; turn++) {
    const next = timed(work);
    if (next.ms < fastest.ms) fastest = next;
    baselineMs = Math.min(baselineMs, timed(baseline).ms);
  }
  return { ...fastest, baselineMs };
}
