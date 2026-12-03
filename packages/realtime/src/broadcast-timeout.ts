/**
 * How long a server driver's broadcast waits for the realtime server's response: it runs after the
 * response, and a server that hangs would otherwise hold the function until the host's own limit.
 */
export const BROADCAST_TIMEOUT_MS = 5_000;
