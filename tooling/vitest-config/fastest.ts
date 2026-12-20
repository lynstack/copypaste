/** How many turns `fastestInTurn` runs each work. */
const RUNS = 5;

/**
 * The fastest of a few runs of `work` and of `baseline`, taken in turn, with what `work`'s fastest
 * run returned, in ms of this thread's CPU time: a wait for a busy machine's CPU isn't counted,
 * nor is anything `work` waits for. To compare two works' times: a load that starts between them
 * slows both alike.
 */
export function fastestInTurn<T>(
  work: () => T,
  baseline: () => unknown,
): { ms: number; baselineMs: number; value: T } {
  const timed = <R>(run: () => R) => {
    const before = process.threadCpuUsage();
    const value = run();
    const { user, system } = process.threadCpuUsage(before);
    return { ms: (user + system) / 1000, value };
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
