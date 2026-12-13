import {
  CODE_DIGITS,
  fingerprintsOf,
  isCommitmentTo,
  newKeyShare,
  type KeyShare,
  type Transcript,
} from "@copypaste/crypto/direct-handshake";
import {
  parseDirectControl,
  type DirectControl,
  type DirectFileInfo,
  type DirectSignal,
} from "@copypaste/protocol/api";
import { FileSender, TransferStopped } from "./file-wire";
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
import { RECOVER_MS, type SignalLink, type TransferState } from "./transfer-state";

/** How many codes the sender's person picks the receiver's from. */
const CODE_OPTIONS = 3;

/** Codes for the person to pick from: `code` among others drawn at random, in random order. */
export function codeOptions(code: string, random = Math.random): string[] {
  const options = new Set([code]);
  while (options.size < CODE_OPTIONS) {
    const n = Math.floor(random() * 10 ** CODE_DIGITS);
    options.add(n.toString().padStart(CODE_DIGITS, "0"));
  }
  const left = [...options];
  const shown: string[] = [];
  while (left.length > 0) shown.push(...left.splice(Math.floor(random() * left.length), 1));
  return shown;
}

/** A transfer this device sends, as `sendDirect` starts it. */
export type SendingTransfer = {
  readonly id: string;
  /**
   * The presence key of the device it goes to: the one invited, then the one its tab says it
   * shows the clip on, after another page took over (a sealed `here`).
   */
  readonly to: string;
  /** Takes a signal heard on the channel for this transfer: from its receiver, to this tab. */
  receive: (signal: DirectSignal) => void;
  /** The person picked `code` as the one the receiver shows; any other, "" included, ends it. */
  choose: (code: string) => void;
  /**
   * Holds the bytes while the receiver isn't on the clip (`held`), or lets them go again; held
   * `RECOVER_MS`, it ends (`peerLeft`).
   */
  hold: (held: boolean) => void;
  /** Stops it, telling the receiver. */
  cancel: () => void;
  /** Another page of this tab shows the clip: the receiver is told its presence key. */
  moved: () => void;
};

/**
 * Starts sending `file` to the device at presence key `to`: invites it, and goes on as each
 * signal, the person's choice and the connection allow, telling `onState` each change. `info`
 * is the invite's description of the file, as the clip's key seals it (`encrypted`) or not.
 */
export function sendDirect(options: {
  id: string;
  to: string;
  file: File;
  link: SignalLink;
  peers: PeerFactory;
  stunUrls: readonly string[];
  invite: { encrypted: boolean; info: string };
  onState: (state: TransferState) => void;
}): SendingTransfer {
  const { id, file, peers, link } = options;
  /** The receiver's presence key, and its tab's address once it accepted. */
  let to = options.to;
  let receiver: string | null = null;
  let connection: RTCPeerConnection | null = null;
  let channel: RTCDataChannel | null = null;
  let sender: FileSender | null = null;
  /** What this end offered once the receiver accepted: its key share and offer. */
  let offered: {
    connection: RTCPeerConnection;
    commitment: string;
    share: KeyShare;
    fingerprints: string[];
    offer: RTCSessionDescriptionInit;
  } | null = null;
  let answered = false;
  /** The checked handshake, once the receiver's answer kept its commitment. */
  let agreed:
    | (Handshake & {
        connection: RTCPeerConnection;
        local: RTCSessionDescriptionInit;
        answerSdp: string;
      })
    | null = null;
  const candidates = heldCandidates();
  let confirmed = false;
  let held = false;
  let gaveUpWaiting = () => {};
  const info: DirectFileInfo = { name: file.name, size: file.size, type: file.type };
  const control = (message: DirectControl) => {
    if (channel?.readyState === "open") channel.send(JSON.stringify(message));
  };
  const life = transferLife({
    id,
    peer: () => receiver,
    to: () => receiver ?? to,
    link,
    onState: options.onState,
    stop(tell) {
      if (tell) control({ t: "cancel" });
      sender?.stop(new TransferStopped("The transfer ended"));
      if (connection) closeGently(connection, channel);
    },
    farewell: (reason) => agreed?.seal({ kind: "end", reason }) ?? null,
  });
  const { end, signal } = life;

  async function onAccept(from: string, presenceKey: string, commitment: string) {
    receiver = from;
    to = presenceKey;
    life.set({ phase: "connecting" });
    const [share, certificate] = await Promise.all([newKeyShare(), peers.certificate()]);
    // Ended meanwhile: a connection made now would never be closed.
    if (life.ended()) return;
    const pc = peers.connection(connectionConfig(options.stunUrls, certificate));
    connection = pc;
    const dc = pc.createDataChannel("file");
    channel = dc;
    dc.addEventListener("open", () => life.run(move(dc)));
    dc.addEventListener("close", () => end("lost", false));
    dc.addEventListener("message", (event: MessageEvent<unknown>) => {
      onControl(parseDirectControl(String(event.data)));
    });
    const offer = await pc.createOffer();
    const fingerprints = fingerprintsIn(offer.sdp);
    offered = { connection: pc, commitment, share, fingerprints, offer };
    signal("direct-offer", { sdp: withoutCandidates(offer.sdp), publicKey: share.publicKey });
  }

  async function onAnswer(sdp: string, publicKey: string, nonce: string) {
    if (!offered || answered) return;
    answered = true;
    const { connection: pc, commitment, share } = offered;
    const receiverFingerprints = fingerprintsOf(sdp);
    if (!receiverFingerprints) return end("mismatch", false);
    const receiverShare = { transferId: id, fingerprints: receiverFingerprints, publicKey };
    if (!(await isCommitmentTo(commitment, receiverShare, nonce))) return end("mismatch", false);
    const transcript: Transcript = {
      transferId: id,
      senderFingerprints: offered.fingerprints,
      senderPublicKey: share.publicKey,
      receiverFingerprints,
      receiverPublicKey: publicKey,
      commitment,
      nonce,
    };
    const opened = await handshakeOf(transcript, "sender", share.privateKey);
    agreed = { ...opened, connection: pc, local: offered.offer, answerSdp: sdp };
    life.set({
      phase: "comparing",
      code: opened.code,
      options: codeOptions(opened.code),
      confirmed: false,
      peerConfirmed: false,
    });
  }

  async function onSealed(box: string) {
    if (!agreed) return;
    const pc = agreed.connection;
    const opened = await agreed.open(box);
    const restart = await takeBox(opened, life, candidates, (key) => (to = key));
    // The receiver seals answers to a restart alone.
    if (restart?.type !== "answer") return;
    await pc.setRemoteDescription({ type: "answer", sdp: withoutCandidates(restart.sdp) });
    for (const candidate of restart.candidates) await pc.addIceCandidate(candidate);
  }

  async function confirm(own: NonNullable<typeof agreed>) {
    confirmed = true;
    const pc = own.connection;
    watchMoving(life, pc, () => life.run(restart(pc, own)));
    const answer = { type: "answer", sdp: withoutCandidates(own.answerSdp) } as const;
    await confirmHere(life, pc, own, candidates, own.local, () => pc.setRemoteDescription(answer));
  }

  async function restart(pc: RTCPeerConnection, own: Handshake) {
    pc.restartIce();
    const restarted = await pc.createOffer();
    const found = gathered(pc);
    await pc.setLocalDescription(restarted);
    const sdp = withoutCandidates(restarted.sdp);
    const box = await own.seal({ kind: "restart", type: "offer", sdp, candidates: await found });
    signal("direct-sealed", { box });
  }

  /** The connection opened: sends the file, held while the receiver is away. */
  async function move(dc: RTCDataChannel) {
    const going = new FileSender(dc, (bytes) => life.update("moving", { bytes }));
    sender = going;
    if (held) going.pause();
    life.set({ phase: "moving", bytes: 0, total: file.size, held, reconnecting: false });
    control({ t: "file", info });
    // Stopped, it rejects with `TransferStopped` once ended; any other error ends it as failed.
    await going.send(file);
  }

  function onControl(message: DirectControl | null) {
    switch (message?.t) {
      case "ack":
        return sender?.acked(message.size);
      case "cancel":
        return end("canceled", true);
      case "done":
        if (message.size !== file.size || sender?.sent !== file.size) return end("failed", false);
        return life.done(file.size);
    }
  }

  signal("direct-invite", { presenceKey: link.presenceKey(), ...options.invite });

  return {
    id,
    get to() {
      return to;
    },
    receive(heard) {
      if (!life.isFor(heard)) return;
      if (heard.event === "direct-accept" && life.state.phase === "waiting") {
        const { from, presenceKey, commitment } = heard.payload;
        life.run(onAccept(from, presenceKey, commitment));
      } else if (heard.event === "direct-answer") {
        life.run(onAnswer(heard.payload.sdp, heard.payload.publicKey, heard.payload.nonce));
      } else if (heard.event === "direct-sealed") life.run(onSealed(heard.payload.box));
      // Unsealed, anyone may claim it: once this person confirmed, a sealed end alone ends it.
      else if (heard.event === "direct-end" && !confirmed) end(heard.payload.reason, true);
    },
    choose(code) {
      if (!agreed || confirmed) return;
      if (code === agreed.code) life.run(confirm(agreed));
      else end("mismatch", false);
    },
    hold(next) {
      if (next === held) return;
      held = next;
      if (next) {
        sender?.pause();
        gaveUpWaiting = life.timers.after(RECOVER_MS, () => end("peerLeft", false));
      } else {
        sender?.resume();
        gaveUpWaiting();
      }
      life.update("moving", { held: next });
    },
    cancel: () => end("canceled", false),
    moved() {
      life.run(tellHere(life, agreed, link));
    },
  };
}
