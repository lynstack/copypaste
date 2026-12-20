/** How many turns `fastestInTurn` gives each work. */
const TURNS = 5;

/**
 * The least CPU time a turn measures, in ms. Linux may show a thread's CPU time only as of its last
 * scheduler tick, up to 4 ms ago, so a shorter work can read as 0.
 */
const TURN_MIN_MS = 10;

/**
 * The time one run of `work` and of `baseline` takes in the fastest of a few turns, taken
 * alternately, with what `work` returned last in its fastest turn, in ms of this thread's CPU time:
 * a wait for a busy machine's CPU isn't counted, nor is anything `work` waits for. A turn repeats a
 * short work until it can be measured, so both must be safe to run any number of times. To compare
 * two works' times: a load that starts between them slows both alike.
 */
export function fastestInTurn<T>(
  work: () => T,
  baseline: () => unknown,
): { ms: number; baselineMs: number; value: T } {
  const timed = <R>(run: () => R) => {
    const before = process.threadCpuUsage();
    for (let runs = 1; ; runs++) {
      const value = run();
      const { user, system } = process.threadCpuUsage(before);
      const ms = (user + system) / 1000;
      if (ms >= TURN_MIN_MS) return { ms: ms / runs, value };
    }
  };
  let fastest = timed(work);
  let baselineMs = timed(baseline).ms;
  for (let turn = 1; turn < TURNS; turn++) {
    const next = timed(work);
    if (next.ms < fastest.ms) fastest = next;
    baselineMs = Math.min(baselineMs, timed(baseline).ms);
  }
  return { ...fastest, baselineMs };
}
