import { describe, expect, it } from "vitest";
import {
  boxKeys,
  codeOf,
  CODE_DIGITS,
  commitTo,
  fingerprintsOf,
  isCommitmentTo,
  newCommitNonce,
  newKeyShare,
  openBox,
  sealBox,
  type ReceiverShare,
  type Transcript,
} from "./direct-handshake.ts";

/** A fingerprint's hex: `bytes` times `byte`, colon-separated. */
const hex = (bytes: number, byte: string) => Array.from({ length: bytes }, () => byte).join(":");
const SHA256 = (byte: string) => `sha-256 ${hex(32, byte)}`;

describe("fingerprintsOf", () => {
  it("lists each fingerprint once, in lower case, sorted", () => {
    const sdp = [
      "v=0",
      `a=fingerprint:sha-512 ${hex(64, "01")}`,
      `a=fingerprint:${SHA256("AB")}`,
      "a=ice-ufrag:x",
      `a=fingerprint:${SHA256("ab").toUpperCase()}`,
      "",
    ].join("\r\n");
    expect(fingerprintsOf(sdp)).toEqual([SHA256("ab"), `sha-512 ${hex(64, "01")}`]);
  });

  it("reads lines ending in LF as well as CRLF, and each hash's digest at its length", () => {
    const sdp = `v=0\na=fingerprint:sha-384 ${hex(48, "0A")}\n`;
    expect(fingerprintsOf(sdp)).toEqual([`sha-384 ${hex(48, "0a")}`]);
  });

  it("is null when it names none", () => {
    expect(fingerprintsOf("v=0\r\na=ice-ufrag:x\r\n")).toBeNull();
  });

  const unclear: Record<string, string> = {
    "a word after the hex": `a=fingerprint:${SHA256("AA")} extra`,
    "a tab between hash and hex": `a=fingerprint:sha-256\t${hex(32, "AA")}`,
    "two spaces between them": `a=fingerprint:sha-256  ${hex(32, "AA")}`,
    "a space before the line": ` a=fingerprint:${SHA256("AA")}`,
    "text before it on the line": `x=a=fingerprint:${SHA256("AA")}`,
    "a trailing space": `a=fingerprint:${SHA256("AA")} `,
    "the attribute in capitals": `A=FINGERPRINT:${SHA256("AA")}`,
    "the attribute in mixed case": `a=Fingerprint:${SHA256("AA")}`,
    "a hash weaker than SHA-256": `a=fingerprint:sha-1 ${hex(20, "AA")}`,
    "a comma in the hex": `a=fingerprint:sha-256 ${hex(31, "AA")},sha-256`,
    "a digest too short for its hash": `a=fingerprint:sha-256 ${hex(31, "AA")}`,
    "a digest too long for its hash": `a=fingerprint:sha-256 ${hex(33, "AA")}`,
    "another hash's length": `a=fingerprint:sha-384 ${hex(32, "AA")}`,
    "a bare CR splitting a line": `a=ice-ufrag:x\ra=fingerprint:${SHA256("AA")}`,
  };
  it.each(Object.entries(unclear))("is null for %s", (_, line) => {
    expect(fingerprintsOf(`v=0\r\na=fingerprint:${SHA256("11")}\r\n${line}\r\n`)).toBeNull();
  });
});

const SHARE: ReceiverShare = {
  transferId: "t-1",
  fingerprints: ["sha-256 aa:bb"],
  publicKey: "BPub",
};

describe("the receiver's commitment", () => {
  it("opens with the share and nonce it was made from", async () => {
    const nonce = newCommitNonce();
    expect(await isCommitmentTo(await commitTo(SHARE, nonce), SHARE, nonce)).toBe(true);
  });

  const changed: Record<string, Partial<ReceiverShare>> = {
    "another transfer": { transferId: "t-2" },
    "another fingerprint": { fingerprints: ["sha-256 aa:bc"] },
    "one more fingerprint": { fingerprints: ["sha-256 aa:bb", "sha-512 cc:dd"] },
    "another key share": { publicKey: "BPuc" },
  };
  it.each(Object.entries(changed))("doesn't open for %s", async (_, change) => {
    const nonce = newCommitNonce();
    const commitment = await commitTo(SHARE, nonce);
    expect(await isCommitmentTo(commitment, { ...SHARE, ...change }, nonce)).toBe(false);
  });

  it("tells apart lists that join to the same text", async () => {
    const nonce = newCommitNonce();
    const a = { ...SHARE, fingerprints: ["sha-256 aa,sha-256", "sha-512 bb"] };
    const b = { ...SHARE, fingerprints: ["sha-256 aa", "sha-256,sha-512 bb"] };
    expect(await isCommitmentTo(await commitTo(a, nonce), b, nonce)).toBe(false);
  });

  it("doesn't open with another nonce, a short one, one not base64url, or another commitment", async () => {
    const nonce = newCommitNonce();
    const commitment = await commitTo(SHARE, nonce);
    expect(await isCommitmentTo(commitment, SHARE, newCommitNonce())).toBe(false);
    const short = "AAAA";
    expect(await isCommitmentTo(await commitTo(SHARE, short), SHARE, short)).toBe(false);
    expect(await isCommitmentTo(commitment, SHARE, "%%%")).toBe(false);
    const unpadded = `${nonce.slice(0, -1)}B`; // 33 bytes' worth of bits: not a nonce it made
    expect(await isCommitmentTo(await commitTo(SHARE, unpadded), SHARE, unpadded)).toBe(false);
    const long = `${nonce}A`;
    expect(await isCommitmentTo(await commitTo(SHARE, long), SHARE, long)).toBe(false);
    expect(await isCommitmentTo(`${commitment}AAAA`, SHARE, nonce)).toBe(false);
  });

  it("makes nonces of 256 bits, never the same twice", () => {
    const a = newCommitNonce();
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(newCommitNonce()).not.toBe(a);
  });
});

const TRANSCRIPT: Transcript = {
  transferId: "t-1",
  senderFingerprints: ["sha-256 11:22"],
  senderPublicKey: "SPub",
  receiverFingerprints: ["sha-256 33:44"],
  receiverPublicKey: "RPub",
  commitment: "C",
  nonce: "N",
};

describe("codeOf", () => {
  it("is CODE_DIGITS digits, the same for the same transcript", async () => {
    const code = await codeOf(TRANSCRIPT);
    expect(code).toMatch(new RegExp(`^\\d{${CODE_DIGITS}}$`));
    expect(CODE_DIGITS).toBe(6);
    expect(await codeOf({ ...TRANSCRIPT })).toBe(code);
  });

  const swapped: Record<string, Partial<Transcript>> = {
    "the transfer": { transferId: "t-2" },
    "the sender's fingerprint": { senderFingerprints: ["sha-256 11:23"] },
    "the sender's key share": { senderPublicKey: "SPuc" },
    "the receiver's fingerprint": { receiverFingerprints: ["sha-256 33:45"] },
    "the receiver's key share": { receiverPublicKey: "RPuc" },
    "the commitment": { commitment: "D" },
    "the nonce": { nonce: "M" },
    "one character moved from a field to the next": {
      senderPublicKey: "SPu",
      receiverFingerprints: ["bsha-256 33:44"],
    },
  };
  it("keeps its leading zeros", async () => {
    expect(await codeOf({ ...TRANSCRIPT, nonce: "9" })).toBe("005177");
  });

  it.each(Object.entries(swapped))("differs when %s differs", async (_, change) => {
    expect(await codeOf({ ...TRANSCRIPT, ...change })).not.toBe(await codeOf(TRANSCRIPT));
  });
});

describe("the boxes", () => {
  async function twoEnds() {
    const [sender, receiver] = await Promise.all([newKeyShare(), newKeyShare()]);
    const transcript = {
      ...TRANSCRIPT,
      senderPublicKey: sender.publicKey,
      receiverPublicKey: receiver.publicKey,
    };
    const atSender = await boxKeys(transcript, "sender", sender.privateKey);
    const atReceiver = await boxKeys(transcript, "receiver", receiver.privateKey);
    return { sender, receiver, transcript, atSender, atReceiver };
  }

  it("opens at the other end what one end sealed, each way", async () => {
    const { atSender, atReceiver } = await twoEnds();
    const toReceiver = await sealBox(atSender.seal, "x", { list: ["s"] });
    expect(await openBox(atReceiver.open, "x", toReceiver)).toEqual({ value: { list: ["s"] } });
    const toSender = await sealBox(atReceiver.seal, "x", { list: ["r"] });
    expect(await openBox(atSender.open, "x", toSender)).toEqual({ value: { list: ["r"] } });
  });

  it("tells a sealed null from a box that doesn't open", async () => {
    const { atSender, atReceiver } = await twoEnds();
    const box = await sealBox(atSender.seal, "x", null);
    expect(await openBox(atReceiver.open, "x", box)).toEqual({ value: null });
  });

  it("doesn't open a box back at the end that sealed it", async () => {
    const { atSender, atReceiver } = await twoEnds();
    expect(await openBox(atSender.open, "x", await sealBox(atSender.seal, "x", 1))).toBeNull();
    expect(await openBox(atReceiver.open, "x", await sealBox(atReceiver.seal, "x", 1))).toBeNull();
  });

  it("doesn't open for a relay that swapped a key share, nor under another transcript", async () => {
    const { sender, receiver, transcript, atReceiver } = await twoEnds();
    const relay = await newKeyShare();
    const swapped = { ...transcript, receiverPublicKey: relay.publicKey };
    const atFooledSender = await boxKeys(swapped, "sender", sender.privateKey);
    expect(
      await openBox(atReceiver.open, "x", await sealBox(atFooledSender.seal, "x", 1)),
    ).toBeNull();
    const other = await boxKeys({ ...transcript, nonce: "M" }, "receiver", receiver.privateKey);
    const right = await boxKeys(transcript, "sender", sender.privateKey);
    expect(await openBox(other.open, "x", await sealBox(right.seal, "x", 1))).toBeNull();
  });

  it("doesn't open under another label, tampered, cut short or malformed", async () => {
    const { atSender, atReceiver } = await twoEnds();
    const box = await sealBox(atSender.seal, "candidates", 1);
    expect(await openBox(atReceiver.open, "file", box)).toBeNull();
    const bytes = Buffer.from(box, "base64url");
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
    expect(await openBox(atReceiver.open, "candidates", bytes.toString("base64url"))).toBeNull();
    expect(await openBox(atReceiver.open, "candidates", box.slice(0, 16))).toBeNull();
    expect(await openBox(atReceiver.open, "candidates", "%%%")).toBeNull();
  });

  it("keeps the keys it makes inside Web Crypto", async () => {
    const { sender, atSender } = await twoEnds();
    expect(sender.privateKey.extractable).toBe(false);
    expect(atSender.seal.extractable).toBe(false);
    expect(atSender.open.extractable).toBe(false);
  });

  it("seals the same value differently each time", async () => {
    const { atSender } = await twoEnds();
    expect(await sealBox(atSender.seal, "x", 1)).not.toBe(await sealBox(atSender.seal, "x", 1));
  });
});

// Known answers, made once under fixed inputs: a label, the framing or a derivation that changes
// fails here, as the two ends of a transfer may run different versions of the page.
describe("known answers", () => {
  const SENDER_JWK = {
    d: "3irdbWzMDcnNWth4T-Gq35qN33-QhWcuoz7kyBvj1zc",
    x: "AIt1JrA0TH3-s-8ewc-UXkcwvfb53LQtMbqX9VV80_g",
    y: "YIL-hOladUA2TpJAQyGxNNe1Ljx7CL-l87gqZl_VyCk",
  };
  const nonce = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
  const share: ReceiverShare = {
    transferId: "t-1",
    fingerprints: ["sha-256 aa:bb", "sha-512 cc:dd"],
    publicKey:
      "BJj-QAXRn6cDjwYRXAMgvx0tr3JXqNiNNuyOa4I9qB_SDDhdywbzz7XVZWijx0p9YGfxNOKTUn0bv0ZpviViyn0",
  };
  const transcript: Transcript = {
    transferId: "t-1",
    senderFingerprints: ["sha-256 11:22", "sha-384 33:44"],
    senderPublicKey:
      "BACLdSawNEx9_rPvHsHPlF5HML32-dy0LTG6l_VVfNP4YIL-hOladUA2TpJAQyGxNNe1Ljx7CL-l87gqZl_VyCk",
    receiverFingerprints: share.fingerprints,
    receiverPublicKey: share.publicKey,
    commitment: "20RtutGA3Ci3EQlJ5x1mzKZsXwzQteZGHBEzPg35Lqg",
    nonce,
  };

  it("commits and makes the code as it always has", async () => {
    expect(await commitTo(share, nonce)).toBe(transcript.commitment);
    expect(await codeOf(transcript)).toBe("594453");
  });

  it("opens at the sender a box the receiver sealed under the fixed key shares", async () => {
    const own = await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", ...SENDER_JWK },
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"],
    );
    const keys = await boxKeys(transcript, "sender", own);
    const box = "dVEofFGcblF294uDcH0WS2rtOhU-Dh1vAH5WXtPPaE40_xaD3YPWicc1";
    expect(await openBox(keys.open, "direct-sealed", box)).toEqual({ value: { list: ["a"] } });
  });
});
