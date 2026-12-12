/**
 * Whether one more message may go out now, `perSecond` at most in any second: counts it when it
 * may. Keeps what a device sends on a channel within what a realtime server takes of one
 * connection (`FRAME_BUDGET`), however often what it answers arrives.
 */
export function sendingCap(perSecond: number, now: () => number) {
  let sent: number[] = [];
  return () => {
    const at = now();
    sent = sent.filter((t) => at - t < 1_000);
    if (sent.length >= perSecond) return false;
    sent.push(at);
    return true;
  };
}
