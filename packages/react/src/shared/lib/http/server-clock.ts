// How far this device's clock is from the server's, so a countdown matches when the server
// considers a clip expired even on a device whose clock is off.

let offsetMs = 0;

/** A slower round trip, e.g. one held open by a frozen page, says too little about its response. */
const MAX_ROUND_TRIP_MS = 2_000;

/**
 * Records a response's `Date` header (whole seconds) against the request's round trip, in
 * epoch ms. A missing or unparsable header, or a slow round trip, leaves the offset as it was.
 */
export function noteServerDate(header: string | null, sentAt: number, receivedAt: number) {
  const serverMs = header ? Date.parse(header) : NaN;
  if (Number.isNaN(serverMs) || receivedAt - sentAt > MAX_ROUND_TRIP_MS) return;
  // The header is truncated to the second, so it means some time within the next 1000 ms.
  offsetMs = serverMs + 500 - (sentAt + receivedAt) / 2;
}

/** The server's current time in epoch ms, as best this device knows it. */
export function serverNow(): number {
  return Date.now() + offsetMs;
}
