import { backoffDelay } from "../http/backoff.ts";

/**
 * The wait before the first reconnect after a dropped connection, at most; each one in a row
 * waits up to twice as long, up to `RECONNECT_MAX_MS`.
 */
export const RECONNECT_BASE_MS = 2_000;
/** The longest any wait before a reconnect grows to. */
export const RECONNECT_MAX_MS = 10_000;

const RECONNECT_BACKOFF = { baseMs: RECONNECT_BASE_MS, maxMs: RECONNECT_MAX_MS };

/**
 * How long to wait before the `attempt`th reconnect in a row (0: the first), jittered
 * (`backoffDelay`): a realtime server that restarts would otherwise get every tab back in the
 * same second, each asking for a token and the clip.
 */
export const reconnectDelay = (attempt: number) => backoffDelay(attempt, RECONNECT_BACKOFF);

/** The longest `reconnectDelay` waits for the `attempt`th reconnect, past every jitter. */
export const longestReconnectWait = (attempt: number) =>
  backoffDelay(attempt, RECONNECT_BACKOFF, () => 1);
