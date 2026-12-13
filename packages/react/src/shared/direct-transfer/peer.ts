// What a direct transfer needs of WebRTC, behind one seam the tests replace: a certificate made for
// one transfer, a connection that gathers no address until asked, and its candidates once it is.

import { MAX_DIRECT_CANDIDATES, type DirectBoxed } from "@copypaste/protocol/api";

/** An ICE candidate as a sealed box carries it. */
export type DirectCandidate = Extract<DirectBoxed, { kind: "confirmed" }>["candidates"][number];

/** How a transfer makes its certificate and connection; `browserPeers` in a page. */
export type PeerFactory = {
  certificate: () => Promise<RTCCertificate>;
  connection: (config: RTCConfiguration) => RTCPeerConnection;
};

export const browserPeers: PeerFactory = {
  certificate: () =>
    RTCPeerConnection.generateCertificate({ name: "ECDSA", namedCurve: "P-256" } as never),
  connection: (config) => new RTCPeerConnection(config),
};

/** A connection's settings: the STUN servers it asks, and the certificate made for it. */
export const connectionConfig = (
  stunUrls: readonly string[],
  certificate: RTCCertificate,
): RTCConfiguration => ({
  iceServers: stunUrls.map((urls) => ({ urls })),
  certificates: [certificate],
});

/** Whether this browser can make a direct connection at all. */
export const hasPeerConnections = (): boolean => typeof RTCPeerConnection === "function";

/**
 * `sdp` without its candidates: a description goes over the clip's channel before either person
 * confirmed the code, so it names no address; candidates follow, sealed, once one has.
 */
export function withoutCandidates(sdp: string | undefined): string {
  // A description always holds its SDP; the type allows none.
  return (sdp ?? "")
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("a=candidate:") && line !== "a=end-of-candidates")
    .join("\r\n");
}

/** What `gathered` gives: the connection's candidates, as a box carries them. */
function asCandidate(found: RTCIceCandidate): DirectCandidate {
  return {
    candidate: found.candidate,
    sdpMid: found.sdpMid,
    sdpMLineIndex: found.sdpMLineIndex,
    usernameFragment: found.usernameFragment,
  };
}

/** How long to wait for a connection's candidates: a STUN server that never answers takes long. */
export const GATHER_MS = 3_000;

/**
 * The candidates `connection` gathers from now, once it says it has all of them or after
 * `GATHER_MS`, whichever comes first, `MAX_DIRECT_CANDIDATES` at most. Call it before
 * `setLocalDescription`, which starts the gathering.
 */
export function gathered(connection: RTCPeerConnection): Promise<DirectCandidate[]> {
  const found: DirectCandidate[] = [];
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      connection.removeEventListener("icecandidate", onCandidate);
      resolve(found.slice(0, MAX_DIRECT_CANDIDATES));
    };
    const onCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (event.candidate === null) return finish();
      if (event.candidate.candidate !== "") found.push(asCandidate(event.candidate));
    };
    const timer = setTimeout(finish, GATHER_MS);
    connection.addEventListener("icecandidate", onCandidate);
  });
}

/** How long a closed data channel may take to send what it holds before its connection closes. */
export const DRAIN_MS = 3_000;

/**
 * Closes `channel`, which first sends what it holds (a last `done` or `cancel`), then
 * `connection` once the channel closed or after `DRAIN_MS`: closing the connection at once would
 * drop what the channel held.
 */
export function closeGently(connection: RTCPeerConnection, channel: RTCDataChannel | null) {
  if (!channel || channel.readyState === "closed") return connection.close();
  const closeConnection = () => {
    clearTimeout(timer);
    connection.close();
  };
  const timer = setTimeout(closeConnection, DRAIN_MS);
  channel.addEventListener("close", closeConnection);
  channel.close();
}
