import * as v from "valibot";
import { base64 } from "./clip-fields.ts";

// The messages two devices exchange on a clip's channel to set up a direct transfer, and those
// they send each other over the data channel once it opens. Every device on the channel hears the
// first kind, and the realtime server relays them: nothing in them is trusted until the code both
// people compare matches (`@copypaste/crypto/direct-handshake`).

/** A presence key on the channel; any device may claim any, so it only addresses a message. */
const PresenceKey = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
/**
 * The id a tab draws for its transfers, kept by each page of the tab (a language switch mounts a
 * new page under a new presence key); any device may claim any, so it only addresses a message.
 */
const Address = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
/** A transfer's id, which the sender draws at random. */
const TransferId = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
/** Base64url of at most `maxLength` characters; what is refused is never read, so no message. */
const base64url = (maxLength: number) =>
  v.pipe(v.string(), v.maxLength(maxLength), v.regex(/^[A-Za-z0-9_-]+$/));
/** A P-256 point, raw and base64url: 65 bytes. */
const PublicKey = base64url(87);
/** A SHA-256 digest or a 256-bit nonce, base64url. */
const Digest = base64url(43);
/** A session description without candidates: a data channel's alone is about 1 KB. */
export const MAX_DIRECT_SDP_BYTES = 8 * 1024;
const Sdp = v.pipe(v.string(), v.minLength(1), v.maxBytes(MAX_DIRECT_SDP_BYTES));
/** What the invite says of the file, as `DirectFileInfo`'s JSON: sealed on an encrypted clip. */
export const MAX_DIRECT_INFO_BYTES = 2 * 1024;
/** A sealed box (`sealBox`): what one end tells the other once the code is confirmed. */
export const MAX_DIRECT_BOX_BYTES = 16 * 1024;

/**
 * Every message names its transfer, the address of the tab that sends it, and that of the tab it
 * is for; the invite, sent before the sender knows the receiver's address, names its presence key.
 */
const Addressed = { id: TransferId, from: Address, to: Address };

/** Why a transfer ended, as the end that ended it says. */
export const DIRECT_END_REASONS = [
  /** The receiver's person said no to the invite. */
  "declined",
  /** The receiver's browser can't save a file as it arrives. */
  "unsupported",
  /** A person stopped it, or closed the page. */
  "canceled",
  /** A person said the codes differ, or the receiver's values weren't what it committed to. */
  "mismatch",
  /** The two devices couldn't connect, or lost each other for good. */
  "failed",
] as const;
export type DirectEndReason = (typeof DIRECT_END_REASONS)[number];

const DirectSignal = v.variant("event", [
  /** The sender, at presence key `presenceKey`, asks the device at presence key `to` for a file. */
  v.object({
    event: v.literal("direct-invite"),
    payload: v.object({
      ...Addressed,
      to: PresenceKey,
      presenceKey: PresenceKey,
      encrypted: v.boolean(),
      info: base64("info", MAX_DIRECT_INFO_BYTES),
    }),
  }),
  /**
   * The receiver, at presence key `presenceKey`, takes it, committing to its fingerprint and key
   * share; the sender answers the first accept alone.
   */
  v.object({
    event: v.literal("direct-accept"),
    payload: v.object({ ...Addressed, presenceKey: PresenceKey, commitment: Digest }),
  }),
  /** The sender's session description and key share. */
  v.object({
    event: v.literal("direct-offer"),
    payload: v.object({ ...Addressed, sdp: Sdp, publicKey: PublicKey }),
  }),
  /** The receiver's, with the nonce that opens its commitment. */
  v.object({
    event: v.literal("direct-answer"),
    payload: v.object({ ...Addressed, sdp: Sdp, publicKey: PublicKey, nonce: Digest }),
  }),
  /** What follows a confirmed code, sealed under the transfer's key (`DirectBoxed`). */
  v.object({
    event: v.literal("direct-sealed"),
    payload: v.object({ ...Addressed, box: base64url(MAX_DIRECT_BOX_BYTES) }),
  }),
  /**
   * One end stopped the transfer. Unsealed: anyone may claim it, so it ends only one whose person
   * hasn't confirmed the code; past that, a sealed `end` does.
   */
  v.object({
    event: v.literal("direct-end"),
    payload: v.object({ ...Addressed, reason: v.picklist(DIRECT_END_REASONS) }),
  }),
]);
export type DirectSignal = v.InferOutput<typeof DirectSignal>;

/** The events of `DirectSignal`, which a device listens for on the clip's channel. */
export const DIRECT_EVENTS: readonly DirectSignal["event"][] = DirectSignal.options.map(
  (option) => option.entries.event.literal,
);

/** Checks a direct-transfer message heard on a clip's channel; null if malformed. */
export function parseDirectSignal(event: string, payload: unknown): DirectSignal | null {
  const result = v.safeParse(DirectSignal, { event, payload });
  return result.success ? result.output : null;
}

/** What the sender says of the file it offers. Its name is the sender's to choose. */
export const DirectFileInfo = v.object({
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(255)),
  size: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  type: v.pipe(v.string(), v.maxLength(255)),
});
export type DirectFileInfo = v.InferOutput<typeof DirectFileInfo>;

/** An ICE candidate, as `RTCIceCandidate.toJSON` gives it. */
const Candidate = v.object({
  candidate: v.pipe(v.string(), v.maxLength(1024)),
  sdpMid: v.nullish(v.pipe(v.string(), v.maxLength(64))),
  sdpMLineIndex: v.nullish(v.pipe(v.number(), v.integer(), v.minValue(0))),
  usernameFragment: v.nullish(v.pipe(v.string(), v.maxLength(256))),
});
/** At most this many candidates in one box: a device has a few per network it is on. */
export const MAX_DIRECT_CANDIDATES = 32;

/**
 * Which of one end's boxes this is, counted from 0: anyone who heard a box may send it again,
 * so the reader takes only a number past the last it took.
 */
const Seq = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** What a `direct-sealed` box holds, once opened. */
export const DirectBoxed = v.variant("kind", [
  /** This end's person confirmed the code: here is where to reach it. */
  v.object({
    kind: v.literal("confirmed"),
    seq: Seq,
    candidates: v.pipe(v.array(Candidate), v.maxLength(MAX_DIRECT_CANDIDATES)),
  }),
  /** A new session description after the connection was lost, with ICE restarted on it. */
  v.object({
    kind: v.literal("restart"),
    seq: Seq,
    type: v.picklist(["offer", "answer"]),
    sdp: Sdp,
    candidates: v.pipe(v.array(Candidate), v.maxLength(MAX_DIRECT_CANDIDATES)),
  }),
  /** This end stopped the transfer, for `reason`. */
  v.object({ kind: v.literal("end"), seq: Seq, reason: v.picklist(DIRECT_END_REASONS) }),
  /**
   * This end's presence key on the clip's channel, again after a page of its tab took over (a
   * language switch), so the other end knows it is still there.
   */
  v.object({ kind: v.literal("here"), seq: Seq, presenceKey: PresenceKey }),
]);
export type DirectBoxed = v.InferOutput<typeof DirectBoxed>;

/**
 * What the two ends say to each other over the data channel, as JSON text; the file's bytes go as
 * binary messages between `file` and `done`.
 */
export const DirectControl = v.variant("t", [
  /** The sender: the file it is about to send. Over DTLS, so it is the file's true details. */
  v.object({ t: v.literal("file"), info: DirectFileInfo }),
  /**
   * The receiver: how many bytes it has handed on to be saved, so the sender keeps no more than a
   * window ahead of what the receiver's disk takes.
   */
  v.object({
    t: v.literal("ack"),
    size: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  }),
  /** The receiver: it saved every byte, `size` in all. */
  v.object({ t: v.literal("done"), size: v.pipe(v.number(), v.safeInteger(), v.minValue(0)) }),
  /** Either end: it stopped. */
  v.object({ t: v.literal("cancel") }),
]);
export type DirectControl = v.InferOutput<typeof DirectControl>;

/** Checks a text message heard on the data channel; null if it isn't one. */
export function parseDirectControl(text: string): DirectControl | null {
  try {
    const result = v.safeParse(DirectControl, JSON.parse(text));
    return result.success ? result.output : null;
  } catch {
    return null;
  }
}
