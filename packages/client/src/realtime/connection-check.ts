"use client";

/** How long the heartbeat sent when the tab is shown again may go without a reply. */
export const SHOWN_CHECK_MS = 3_000;

/**
 * A transport's connection as the check drives it, as realtime-js's client is: `sendHeartbeat`
 * while one still has no reply (`pendingHeartbeatRef` not null) drops it and reconnects.
 */
export type CheckedSocket = {
  isConnected: () => boolean;
  connect: () => void;
  /** Never rejects. */
  sendHeartbeat: () => Promise<void>;
  readonly pendingHeartbeatRef: string | number | null;
};

/**
 * Checks the connection each time the tab is shown again. A hidden, frozen or cached tab's
 * connection can die without a close reaching it, which Realtime notices only when a heartbeat
 * gets no reply, up to two 25 s intervals later. Returns a function that stops the checks;
 * outside a page, it checks nothing.
 */
export function checkConnectionWhenShown(socket: CheckedSocket): () => void {
  // A process with no page (Node: the CLI) is never hidden, so never shown again.
  const runsInPage = typeof document !== "undefined";
  if (!runsInPage) return () => {};
  let check: ReturnType<typeof setTimeout> | undefined;
  const onShown = () => {
    if (document.visibilityState !== "visible" || check !== undefined) return;
    if (!socket.isConnected()) {
      socket.connect();
      return;
    }
    if (socket.pendingHeartbeatRef === null) void socket.sendHeartbeat();
    const sent = socket.pendingHeartbeatRef;
    check = setTimeout(() => {
      check = undefined;
      // Sending while one has no reply makes Realtime drop the connection and reconnect.
      if (sent !== null && socket.pendingHeartbeatRef === sent) void socket.sendHeartbeat();
    }, SHOWN_CHECK_MS);
  };
  document.addEventListener("visibilitychange", onShown);
  document.addEventListener("resume", onShown);
  window.addEventListener("pageshow", onShown);
  return () => {
    clearTimeout(check);
    document.removeEventListener("visibilitychange", onShown);
    document.removeEventListener("resume", onShown);
    window.removeEventListener("pageshow", onShown);
  };
}
