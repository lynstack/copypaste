// The handshake of a direct transfer between two devices on a clip: the receiver commits to its
// DTLS fingerprints and key share before it sees the sender's, both show a code made from
// everything each saw, and what follows a confirmed code is sealed under keys only the two ends
// hold. A relay in the middle must fix what it shows the sender before it learns the receiver's
// values, so each attempt it makes matches the two codes 1 time in 10^6.

import { fromBase64url, toBase64url } from "./base64.ts";
import { hkdfBits } from "./hkdf.ts";

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const ENCODER = new TextEncoder();

/** The receiver's secret that opens its commitment: 256 bits, out of reach of a search. */
export const COMMIT_NONCE_BYTES = 32;
/** Digits in the code both people compare. */
export const CODE_DIGITS = 6;

/** One end's ephemeral key share: its public point (base64url, raw) and its private key. */
export type KeyShare = { publicKey: string; privateKey: CryptoKey };

/** A new key share, made for one transfer and never reused. */
export async function newKeyShare(): Promise<KeyShare> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  return { publicKey: toBase64url(new Uint8Array(raw)), privateKey: pair.privateKey };
}

/** `bytes` bytes of hex, colon-separated, as a fingerprint spells a digest. */
const hexBytes = (bytes: number) => `[0-9a-f]{2}(?::[0-9a-f]{2}){${bytes - 1}}`;
/** A fingerprint as RFC 8122 spells it, with a hash no weaker than SHA-256, whole. */
const FINGERPRINT = new RegExp(
  `^(sha-256 ${hexBytes(32)}|sha-384 ${hexBytes(48)}|sha-512 ${hexBytes(64)})$`,
  "i",
);
/** The attribute a fingerprint line starts with: a name SDP spells in lower case alone. */
const ATTRIBUTE = "a=fingerprint:";

/**
 * The DTLS fingerprints an SDP names, as `<algorithm> <hex>` in lower case, sorted, each once.
 * Null when it names none, or when it holds a line this reading and a browser's might differ
 * on: one spelled otherwise, with a weaker hash, or sharing its line with anything (a bare CR).
 * A caller refuses the description then.
 */
export function fingerprintsOf(sdp: string): string[] | null {
  const found = new Set<string>();
  for (const line of sdp.split(/\r?\n/)) {
    if (!line.toLowerCase().includes(ATTRIBUTE)) continue;
    const match = line.startsWith(ATTRIBUTE) && FINGERPRINT.exec(line.slice(ATTRIBUTE.length));
    if (!match) return null;
    found.add(String(match[1]).toLowerCase());
  }
  return found.size > 0 ? [...found].sort() : null;
}

type Field = string | readonly string[];

/**
 * Each field length-prefixed, and a list as its count then each item so: no two different
 * inputs join to the same bytes.
 */
function framed(fields: readonly Field[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const count = (n: number) => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, n);
    parts.push(bytes);
  };
  const text = (value: string) => {
    const bytes = ENCODER.encode(value);
    count(bytes.length);
    parts.push(bytes);
  };
  for (const field of fields) {
    if (typeof field === "string") {
      text(field);
    } else {
      count(field.length);
      field.forEach(text);
    }
  }
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function sha256(fields: readonly Field[]): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", framed(fields)));
}

/** What the receiver commits to, in its request, before the sender reveals anything. */
export type ReceiverShare = {
  /** The transfer's id, as the sender's invite named it. */
  transferId: string;
  /** Its certificate's fingerprints (`fingerprintsOf` form), which its SDP must name exactly. */
  fingerprints: readonly string[];
  /** Its key share's public point. */
  publicKey: string;
};

/** A nonce as `newCommitNonce` makes it: `COMMIT_NONCE_BYTES` bytes, base64url. */
const NONCE = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** A new nonce to open a commitment with, base64url. */
export function newCommitNonce(): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(COMMIT_NONCE_BYTES)));
}

/** The receiver's commitment to `share` under `nonce`, base64url. */
export async function commitTo(share: ReceiverShare, nonce: string): Promise<string> {
  const { transferId, fingerprints, publicKey } = share;
  const fields = ["copypaste direct commit v1", transferId, fingerprints, publicKey, nonce];
  return toBase64url(await sha256(fields));
}

/**
 * Whether `commitment` is the receiver's to `share` under `nonce`. Not a secret compare: the nonce
 * is public once sent, and the sender alone checks it.
 */
export async function isCommitmentTo(
  commitment: string,
  share: ReceiverShare,
  nonce: string,
): Promise<boolean> {
  if (!NONCE.test(nonce)) return false;
  return commitment === (await commitTo(share, nonce));
}

/** Everything both ends saw of a handshake, in the order each side reads it. */
export type Transcript = {
  transferId: string;
  senderFingerprints: readonly string[];
  senderPublicKey: string;
  receiverFingerprints: readonly string[];
  receiverPublicKey: string;
  commitment: string;
  nonce: string;
};

const transcriptFields = (t: Transcript): Field[] => [
  "copypaste direct transcript v1",
  t.transferId,
  t.senderFingerprints,
  t.senderPublicKey,
  t.receiverFingerprints,
  t.receiverPublicKey,
  t.commitment,
  t.nonce,
];

/**
 * The code both people compare, `CODE_DIGITS` digits: the same on both ends only when each saw
 * the other's own fingerprints and key share.
 */
export async function codeOf(transcript: Transcript): Promise<string> {
  const digest = await sha256(["copypaste direct code v1", ...transcriptFields(transcript)]);
  const value = new DataView(digest.buffer).getUint32(0) % 10 ** CODE_DIGITS;
  return value.toString().padStart(CODE_DIGITS, "0");
}

/** Which end of the transfer this is. */
export type DirectRole = "sender" | "receiver";

/** The keys one end seals what it sends with, and opens what the other end sent with. */
export type BoxKeys = { seal: CryptoKey; open: CryptoKey };

/**
 * The AES-GCM keys for what follows a confirmed code (candidates, a restart), one each way, from
 * this end's private key and the other end's public point as the transcript names it: the same
 * pair at both ends only when neither share was swapped, which the code shows. A box opens only
 * at the end it was sealed for, never back at its sealer.
 */
export async function boxKeys(
  transcript: Transcript,
  role: DirectRole,
  own: CryptoKey,
): Promise<BoxKeys> {
  const theirPublicKey =
    role === "sender" ? transcript.receiverPublicKey : transcript.senderPublicKey;
  const theirs = await crypto.subtle.importKey(
    "raw",
    fromBase64url(theirPublicKey),
    CURVE,
    false,
    [],
  );
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, own, 256);
  const salt = await sha256(transcriptFields(transcript));
  const keyFrom = async (from: DirectRole) => {
    const bits = await hkdfBits(shared, salt, `copypaste direct box v1 from ${from}`);
    return crypto.subtle.importKey("raw", bits, "AES-GCM", false, ["encrypt", "decrypt"]);
  };
  const other: DirectRole = role === "sender" ? "receiver" : "sender";
  const [seal, open] = await Promise.all([keyFrom(role), keyFrom(other)]);
  return { seal, open };
}

const IV_BYTES = 12;

/**
 * `value` as JSON, sealed under `key` for `label` (what it is: no box opens as another). A box
 * may be sent again by anyone who heard it: what it holds says which it is (a sequence number),
 * and the reader drops one it already took.
 */
export async function sealBox(key: CryptoKey, label: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const params = { name: "AES-GCM", iv, additionalData: ENCODER.encode(label) };
  const sealed = await crypto.subtle.encrypt(params, key, ENCODER.encode(JSON.stringify(value)));
  const out = new Uint8Array(IV_BYTES + sealed.byteLength);
  out.set(iv);
  out.set(new Uint8Array(sealed), IV_BYTES);
  return toBase64url(out);
}

/** What `sealBox` sealed for `label`, parsed; null when it doesn't open (forged, other label). */
export async function openBox(
  key: CryptoKey,
  label: string,
  box: string,
): Promise<{ value: unknown } | null> {
  try {
    const bytes = fromBase64url(box);
    const params = {
      name: "AES-GCM",
      iv: bytes.slice(0, IV_BYTES),
      additionalData: ENCODER.encode(label),
    };
    const plain = await crypto.subtle.decrypt(params, key, bytes.slice(IV_BYTES));
    return { value: JSON.parse(new TextDecoder().decode(plain)) as unknown };
  } catch {
    return null;
  }
}
