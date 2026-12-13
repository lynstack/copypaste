import {
  commitTo,
  newCommitNonce,
  newKeyShare,
  type KeyShare,
} from "@copypaste/crypto/direct-handshake";
import {
  parseDirectControl,
  type DirectControl,
  type DirectFileInfo,
  type DirectSignal,
} from "@copypaste/protocol/api";
import { FileReceiver, TransferStopped } from "./file-wire";
import {
  closeGently,
  connectionConfig,
  gathered,
  withoutCandidates,
  type PeerFactory,
} from "./peer";
import {
  confirmHere,
  fingerprintsIn,
  handshakeOf,
  heldCandidates,
  takeBox,
  tellHere,
  watchMoving,
  type Handshake,
} from "./transfer-core";
import { transferLife } from "./transfer-life";
import type { SignalLink, TransferState } from "./transfer-state";

/** What saving the file needs: whether the browser can, and saving it as it arrives. */
export type FileSaving = {
  /** Whether this browser can save a file as it arrives (`savesAsItArrives`). */
  possible: () => Promise<boolean>;
  /** Saves it as it arrives (`saveAsItArrives`), settling once every byte was handed over. */
  save: (file: { name: string; size: number; stream: ReadableStream<Uint8Array> }) => Promise<void>;
};

/** A transfer offered to this device, as `receiveDirect` takes it. */
export type ReceivingTransfer = {
  readonly id: string;
  /**
   * The presence key of the device it comes from: the one that invited, then the one its tab says
   * it shows the clip on, after another page took over (a sealed `here`).
   */
  readonly from: string;
  /** Takes a signal heard on the channel for this transfer: from its sender, to this tab. */
  receive: (signal: DirectSignal) => void;
  /** The person takes the file: unless the browser can't save it as it arrives. */
  accept: () => void;
  /** The person doesn't want it. */
  decline: () => void;
  /** The person says the code here is the one the sender shows. */
  confirm: () => void;
  /** The person says it isn't: the transfer ends for both. */
  mismatch: () => void;
  cancel: () => void;
  /** Another page of this tab shows the clip: the sender is told its presence key. */
  moved: () => void;
};

/** The fingerprints `certificate` names, as `fingerprintsOf` reads them from a description. */
function fingerprintsOfCertificate(certificate: RTCCertificate): string[] {
  const named = certificate.getFingerprints().map((f) => `${f.algorithm} ${f.value}`.toLowerCase());
  return [...new Set(named)].sort();
}

/**
 * Takes the invite `id` that the tab at address `sender.address`, on presence key
 * `sender.presenceKey`, sent; the invite describes its file as `info` (opened by the caller,
 * under the clip's key if sealed). Waits for the person, and goes on as each signal, the person's
 * answers and the connection allow, telling `onState`.
 */
export function receiveDirect(options: {
  id: string;
  sender: { address: string; presenceKey: string };
  info: DirectFileInfo;
  link: SignalLink;
  peers: PeerFactory;
  stunUrls: readonly string[];
  saving: FileSaving;
  onState: (state: TransferState) => void;
}): ReceivingTransfer {
  const { id, info, peers, saving, link } = options;
  let from = options.sender.presenceKey;
  let connection: RTCPeerConnection | null = null;
  let channel: RTCDataChannel | null = null;
  let receiver: FileReceiver | null = null;
  let committed: {
    share: KeyShare;
    certificate: RTCCertificate;
    fingerprints: string[];
    nonce: string;
    commitment: string;
  } | null = null;
  let handshake:
    (Handshake & { connection: RTCPeerConnection; answer: RTCSessionDescriptionInit }) | null =
    null;
  const candidates = heldCandidates();
  let confirmed = false;
  const control = (message: DirectControl) => {
    if (channel?.readyState === "open") channel.send(JSON.stringify(message));
  };
  const life = transferLife({
    id,
    peer: () => options.sender.address,
    to: () => options.sender.address,
    link,
    onState: options.onState,
    stop(tell) {
      if (tell) control({ t: "cancel" });
      receiver?.fail(new TransferStopped("The transfer ended"));
      if (connection) closeGently(connection, channel);
    },
    farewell: (reason) => handshake?.seal({ kind: "end", reason }) ?? null,
  });
  const { end, signal } = life;

  async function accept() {
    life.set({ phase: "connecting" });
    if (!(await saving.possible())) return end("unsupported", false);
    const [share, certificate] = await Promise.all([newKeyShare(), peers.certificate()]);
    const fingerprints = fingerprintsOfCertificate(certificate);
    const nonce = newCommitNonce();
    const commitment = await commitTo(
      { transferId: id, fingerprints, publicKey: share.publicKey },
      nonce,
    );
    committed = { share, certificate, fingerprints, nonce, commitment };
    signal("direct-accept", { presenceKey: link.presenceKey(), commitment });
  }

  async function onOffer(sdp: string, publicKey: string) {
    if (!committed || connection) return;
    const own = committed;
    const senderFingerprints = fingerprintsIn(sdp);
    const pc = peers.connection(connectionConfig(options.stunUrls, own.certificate));
    connection = pc;
    // The sender restarts ICE; this end answers its new description.
    watchMoving(life, pc, () => {});
    pc.addEventListener("datachannel", ({ channel: dc }) => take(dc));
    await pc.setRemoteDescription({ type: "offer", sdp: withoutCandidates(sdp) });
    const answer = await pc.createAnswer();
    // The description must name exactly what was committed to, or the code would cover another.
    if (fingerprintsIn(answer.sdp).join() !== own.fingerprints.join()) return end("failed", false);
    const transcript = {
      transferId: id,
      senderFingerprints,
      senderPublicKey: publicKey,
      receiverFingerprints: own.fingerprints,
      receiverPublicKey: own.share.publicKey,
      commitment: own.commitment,
      nonce: own.nonce,
    };
    const opened = await handshakeOf(transcript, "receiver", own.share.privateKey);
    handshake = { ...opened, connection: pc, answer };
    signal("direct-answer", {
      sdp: withoutCandidates(answer.sdp),
      publicKey: own.share.publicKey,
      nonce: own.nonce,
    });
    life.set({
      phase: "comparing",
      code: opened.code,
      options: null,
      confirmed: false,
      peerConfirmed: false,
    });
  }

  async function onSealed(box: string) {
    if (!handshake) return;
    const { connection: pc, seal } = handshake;
    const opened = await handshake.open(box);
    const restart = await takeBox(opened, life, candidates, (key) => (from = key));
    // The sender seals the offers that restart ICE alone.
    if (restart?.type !== "offer") return;
    await pc.setRemoteDescription({ type: "offer", sdp: withoutCandidates(restart.sdp) });
    for (const candidate of restart.candidates) await pc.addIceCandidate(candidate);
    const answer = await pc.createAnswer();
    const found = gathered(pc);
    await pc.setLocalDescription(answer);
    const sdp = withoutCandidates(answer.sdp);
    const reply = await seal({ kind: "restart", type: "answer", sdp, candidates: await found });
    signal("direct-sealed", { box: reply });
  }

  /** The sender's data channel opened: the file comes on it. */
  function take(dc: RTCDataChannel) {
    channel = dc;
    dc.binaryType = "arraybuffer";
    dc.addEventListener("message", (event: MessageEvent<unknown>) => onMessage(event.data));
    dc.addEventListener("close", () => end("lost", false));
  }

  function onMessage(data: unknown) {
    if (typeof data === "string") return onControl(parseDirectControl(data));
    if (data instanceof ArrayBuffer && receiver) receiver.push(new Uint8Array(data));
    else end("failed", false);
  }

  function onControl(message: DirectControl | null) {
    switch (message?.t) {
      case "cancel":
        return end("canceled", true);
      case "file":
        // What the invite said, sent before anyone confirmed, must be what the connection says.
        if (receiver) return;
        if (message.info.name !== info.name || message.info.size !== info.size) {
          return end("mismatch", false);
        }
        return life.run(save());
    }
  }

  async function save() {
    const incoming = new FileReceiver(
      info.size,
      (size) => control({ t: "ack", size }),
      (bytes) => life.update("moving", { bytes }),
    );
    receiver = incoming;
    life.set({ phase: "moving", bytes: 0, total: info.size, held: false, reconnecting: false });
    // A save that fails ends the transfer as failed (`TransferLife.run`).
    await saving.save({ name: info.name, size: info.size, stream: incoming.stream });
    // A save that settled before the last byte was read from it (a download canceled) saved a
    // cut copy.
    if (!incoming.complete) return end("failed", false);
    control({ t: "done", size: info.size });
    life.done(info.size);
  }

  return {
    id,
    get from() {
      return from;
    },
    receive(heard) {
      if (!life.isFor(heard)) return;
      if (heard.event === "direct-offer") {
        life.run(onOffer(heard.payload.sdp, heard.payload.publicKey));
      } else if (heard.event === "direct-sealed") life.run(onSealed(heard.payload.box));
      // Unsealed, anyone may claim it: once this person confirmed, a sealed end alone ends it.
      else if (heard.event === "direct-end" && !confirmed) end(heard.payload.reason, true);
    },
    accept() {
      if (life.state.phase === "waiting") life.run(accept());
    },
    decline: () => end("declined", false),
    confirm() {
      if (!handshake || confirmed) return;
      confirmed = true;
      const { connection: pc, answer } = handshake;
      life.run(confirmHere(life, pc, handshake, candidates, answer, async () => {}));
    },
    mismatch: () => end("mismatch", false),
    cancel: () => end("canceled", false),
    moved() {
      life.run(tellHere(life, handshake, link));
    },
  };
}
