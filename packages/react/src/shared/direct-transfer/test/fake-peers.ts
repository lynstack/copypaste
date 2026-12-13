// A stand-in for WebRTC, as the spike in Chromium, Firefox and Safari measured it: a connection
// gathers no candidate before `setLocalDescription`, connects only once each end added the
// other's candidates and holds the description naming the other's certificate and ICE
// credentials, and once dropped comes back only by an ICE restart, its data channel kept.
// `network` says whether two devices can reach each other.

import type { PeerFactory } from "../peer";

let made = 0;

const hex = (bytes: number) =>
  Array.from({ length: bytes }, () =>
    (++made % 256).toString(16).padStart(2, "0").toUpperCase(),
  ).join(":");

/**
 * A certificate with fingerprints of its own, as `getFingerprints` names them: two, the longer
 * first, as nothing promises they come sorted.
 */
class FakeCertificate {
  readonly expires = Number.MAX_SAFE_INTEGER;
  readonly value = hex(32);
  private readonly longer = hex(48);
  getFingerprints() {
    return [
      { algorithm: "sha-384", value: this.longer },
      { algorithm: "sha-256", value: this.value },
    ];
  }
}

/**
 * One end of a data channel; what it sends reaches the other end's `message` a task later, or,
 * while the devices can't reach each other, once they can again.
 */
export class FakeChannel extends EventTarget {
  readyState: RTCDataChannelState = "connecting";
  binaryType: BinaryType = "blob";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  other: FakeChannel | null = null;
  private readonly unsent: (string | ArrayBuffer)[] = [];
  constructor(
    readonly label: string,
    private readonly network: FakeNetwork,
  ) {
    super();
    network.channels.push(this);
  }
  send(data: string | Uint8Array) {
    if (this.readyState !== "open") throw new DOMException("Not open", "InvalidStateError");
    this.unsent.push(typeof data === "string" ? data : data.slice().buffer);
    this.flush();
  }
  /** Delivers what waits, if the devices can reach each other. */
  flush() {
    const other = this.other;
    if (!this.network.reachable) return;
    for (const data of this.unsent.splice(0)) {
      setTimeout(() => {
        if (other?.readyState !== "open" && other?.readyState !== "closing") return;
        // As a browser does, binary data comes as a Blob unless asked as an ArrayBuffer.
        const given = typeof data === "string" || other.binaryType === "arraybuffer";
        other.dispatchEvent(new MessageEvent("message", { data: given ? data : new Blob([data]) }));
      }, 0);
    }
  }
  open() {
    this.readyState = "open";
    this.dispatchEvent(new Event("open"));
  }
  /**
   * Closes both ends once what this end sent before has reached the other, as a browser's
   * closing procedure does; this end sends nothing more meanwhile.
   */
  close() {
    if (this.readyState === "closed" || this.readyState === "closing") return;
    this.readyState = "closing";
    setTimeout(() => {
      this.closeEnd();
      this.other?.closeEnd();
    }, 0);
  }
  /** Closes both ends now, dropping what is on its way, as closing a connection does. */
  abort() {
    this.closeEnd();
    this.other?.closeEnd();
  }
  private closeEnd() {
    if (this.readyState === "closed") return;
    this.readyState = "closed";
    this.dispatchEvent(new Event("close"));
  }
}

/** Whether devices can reach each other, and what each connection gathered. */
export class FakeNetwork {
  reachable = true;
  readonly connections: FakeConnection[] = [];
  /** Every data channel's end, the sender's first. */
  readonly channels: FakeChannel[] = [];
  /** Changes each description a connection creates, as a browser fault would. */
  rewrite: ((sdp: string, type: RTCSdpType) => string) | null = null;
  /** Every connection that gathered candidates, by the order it began. */
  readonly gathering: FakeConnection[] = [];

  peers(): PeerFactory {
    return {
      certificate: async () => new FakeCertificate() as unknown as RTCCertificate,
      connection: (config) => new FakeConnection(this, config) as unknown as RTCPeerConnection,
    };
  }

  /** Every connection drops, as when a device changes network. */
  drop() {
    this.reachable = false;
    for (const c of this.connections) c.drop();
  }

  /** The devices can reach each other again: connections whose ICE restarted reconnect. */
  heal() {
    this.reachable = true;
    for (const c of this.connections) c.tryConnect();
    for (const c of this.connections) c.flush();
  }
}

let ufrags = 0;

const SDP_TYPES: readonly RTCSdpType[] = ["offer", "answer"];

/** The ICE credentials `sdp` names. */
const ufragOf = (sdp: string | undefined) => /a=ice-ufrag:(\S+)/.exec(sdp ?? "")?.[1];

export class FakeConnection extends EventTarget {
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  iceConnectionState: RTCIceConnectionState = "new";
  readonly certificate: FakeCertificate;
  readonly remoteCandidates: RTCIceCandidateInit[] = [];
  closed = false;
  ufrag = `u${++ufrags}`;
  /** The credentials this connection held when it dropped: they connect no more. */
  private droppedUfrag: string | null = null;
  private restarting = false;
  private channel: FakeChannel | null = null;
  /** The end of the other's data channel this connection took. */
  answered: FakeChannel | null = null;

  constructor(
    private readonly network: FakeNetwork,
    readonly config: RTCConfiguration,
  ) {
    super();
    const [certificate] = config.certificates ?? [];
    this.certificate = certificate as unknown as FakeCertificate;
    network.connections.push(this);
  }

  private sdp(type: RTCSdpType) {
    const fingerprints = this.certificate
      .getFingerprints()
      .map((f) => `a=fingerprint:${f.algorithm} ${f.value}`);
    const sdp = ["v=0", `a=type:${type}`, `a=ice-ufrag:${this.ufrag}`, ...fingerprints, ""].join(
      "\r\n",
    );
    return this.network.rewrite?.(sdp, type) ?? sdp;
  }

  createDataChannel(label: string) {
    this.channel = new FakeChannel(label, this.network);
    return this.channel;
  }

  /** Sends what its channel's ends hold back. */
  flush() {
    this.channel?.flush();
    this.channel?.other?.flush();
  }

  async createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
    this.checked();
    if (this.restarting || options?.iceRestart) this.ufrag = `u${++ufrags}`;
    this.restarting = false;
    return { type: "offer", sdp: this.sdp("offer") };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    this.checked();
    if (this.remoteDescription?.type !== "offer") {
      throw new DOMException("No offer", "InvalidStateError");
    }
    // An offer that restarted ICE is answered with new credentials too.
    if (this.droppedUfrag === this.ufrag) this.ufrag = `u${++ufrags}`;
    return { type: "answer", sdp: this.sdp("answer") };
  }

  restartIce() {
    this.restarting = true;
  }

  /** Throws as a browser does for a description of no known type, or a closed connection. */
  private checked(description?: RTCSessionDescriptionInit) {
    if (this.closed) throw new DOMException("Closed", "InvalidStateError");
    if (description && !SDP_TYPES.includes(description.type)) {
      throw new TypeError("Not a description's type");
    }
  }

  async setLocalDescription(description: RTCSessionDescriptionInit) {
    this.checked(description);
    this.localDescription = description;
    this.network.gathering.push(this);
    // Off every network, it finds no way to be reached.
    const reachable = this.network.reachable;
    setTimeout(() => {
      if (!reachable) {
        this.dispatchEvent(Object.assign(new Event("icecandidate"), { candidate: null }));
        return;
      }
      const candidate = {
        candidate: `candidate:1 1 udp 1 192.0.2.${this.network.connections.indexOf(this)} 9 typ host`,
        sdpMid: "0",
        sdpMLineIndex: 0,
        usernameFragment: this.ufrag,
      };
      this.dispatchEvent(Object.assign(new Event("icecandidate"), { candidate }));
      this.dispatchEvent(Object.assign(new Event("icecandidate"), { candidate: null }));
    }, 0);
  }

  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    this.checked(description);
    this.remoteDescription = description;
    this.tryConnect();
  }

  async addIceCandidate(candidate: RTCIceCandidateInit) {
    this.checked();
    this.remoteCandidates.push(candidate);
    this.tryConnect();
  }

  /** The connection whose certificate this one's remote description names. */
  private get peer(): FakeConnection | undefined {
    const sdp = this.remoteDescription?.sdp ?? "";
    return this.network.connections.find((c) => c !== this && sdp.includes(c.certificate.value));
  }

  /** Whether its credentials, as the other end knows them, may connect. */
  private get ready() {
    const known = ufragOf(this.peer?.remoteDescription?.sdp);
    return (
      !this.closed &&
      ufragOf(this.localDescription?.sdp) === this.ufrag &&
      known === this.ufrag &&
      this.ufrag !== this.droppedUfrag &&
      // A candidate of the other end's credentials as they are now: older ones lead nowhere.
      this.remoteCandidates.some((c) => c.usernameFragment === this.peer?.ufrag)
    );
  }

  /** It drops: the credentials it holds connect no more. */
  drop() {
    this.droppedUfrag = this.ufrag;
    this.setIce("disconnected");
  }

  setIce(state: RTCIceConnectionState) {
    if (this.closed || this.iceConnectionState === state) return;
    this.iceConnectionState = state;
    this.dispatchEvent(new Event("iceconnectionstatechange"));
  }

  tryConnect() {
    const peer = this.peer;
    if (!peer || !this.ready || !peer.ready || peer.peer !== this || !this.network.reachable)
      return;
    if (this.iceConnectionState === "connected") return;
    this.setIce("connected");
    peer.setIce("connected");
    const offerer = this.channel ? this : peer.channel ? peer : null;
    const answerer = offerer === this ? peer : this;
    const local = offerer?.channel;
    if (!offerer || !local || local.other) return;
    const remote = new FakeChannel(local.label, this.network);
    local.other = remote;
    remote.other = local;
    answerer.answered = remote;
    answerer.dispatchEvent(Object.assign(new Event("datachannel"), { channel: remote }));
    remote.open();
    local.open();
  }

  close() {
    this.closed = true;
    (this.channel ?? this.answered)?.abort();
  }
}
