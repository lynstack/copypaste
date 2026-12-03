/** How the server reaches the realtime server its devices' channels are on. */
export type RealtimeDriver = {
  /**
   * Sends `event` with `payload` to every device on `topic`, as the server, which may send where
   * no device's token may (`broadcastToClip` sends only on events topics). Throws when the
   * realtime server refuses it, or hasn't responded in time (`BROADCAST_TIMEOUT_MS`).
   */
  broadcast: (topic: string, event: string, payload: Record<string, unknown>) => Promise<void>;
};
