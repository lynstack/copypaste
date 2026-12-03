// What a write-only link's holder sends into an encrypted clip (an entry) is sealed to the clip's
// entry public key, so the holder, who may write and never read, opens nothing it or anyone else
// sent. The private key stays with the clip, wrapped by its content key: whoever reads the clip
// opens its entries. The server hands the public key out, so each write-only link keeps a code its
// own secret makes of it (`entryKeyMac`): a holder seals only to a key the clip's creator gave its
// link, never to one a server put in its place. The public key seals for anyone who has it, the
// server among them, so an entry's key is made of its sender's link secret too (`senderKey`): an
// entry opens only as one a link's holder sent, never as one the server wrote.

import { LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import { ENTRY_PUBLIC_KEY_BYTES } from "@copypaste/core/limits";
import { fromBase64, fromBase64url, toBase64, toBase64url } from "./base64.ts";
import { associatedData } from "./clip-keys.ts";
import { hkdfBits } from "./hkdf.ts";
import { decryptBytes, encryptBytes } from "./passphrase-cipher.ts";

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
/** Bytes of a P-256 private key, and of each coordinate of its public point. */
const SCALAR_BYTES = 32;

// HKDF's `info` of each key made here, and the label each sealed thing's associated data starts
// with: none meets another's, nor one of `clip-keys`.
const INFO = {
  entry: "copypaste entry v1",
  entryKeyMac: "copypaste entry key mac v1",
  entrySender: "copypaste entry sender v1",
} as const;
const SEALED = {
  entry: "copypaste entry v1",
  entryPrivateKey: "copypaste entry private key v1",
  entryPublicKey: "copypaste entry public key v1",
} as const;

/**
 * A clip's entry key pair as made: its public key (a P-256 point, uncompressed, base64), which the
 * clip keeps as it is, and its private key's bytes, held only to wrap them (`wrapEntryPrivateKey`).
 */
export type NewEntryKeyPair = { publicKey: string; privateKey: Uint8Array<ArrayBuffer> };

/** A new entry key pair, for a clip's new key: none outlives the clip key it was made for. */
export async function newEntryKeyPair(): Promise<NewEntryKeyPair> {
  const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
  const [point, jwk] = await Promise.all([
    crypto.subtle.exportKey("raw", pair.publicKey),
    crypto.subtle.exportKey("jwk", pair.privateKey),
  ]);
  if (jwk.d === undefined) throw new Error("A private key has no scalar");
  return { publicKey: toBase64(new Uint8Array(point)), privateKey: fromBase64url(jwk.d) };
}

/** The point `publicKey` holds; throws unless it is a P-256 point's size, uncompressed. */
function pointOf(publicKey: string): Uint8Array<ArrayBuffer> {
  const point = fromBase64(publicKey);
  if (point.length !== ENTRY_PUBLIC_KEY_BYTES) throw new Error("Not an entry public key");
  return point;
}

function joined(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

const importPublicKey = (point: Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey("raw", point, CURVE, false, []);

// Bound to its public key too: whoever unwraps the private key under the content key knows the
// public key beside it is its pair's, as the clip's key holder made it, not one put in its place.
const privateKeyData = (keyId: string, publicKey: string) =>
  associatedData(SEALED.entryPrivateKey, [keyId, publicKey]);

/**
 * The private key's bytes of the entry key pair `pair`, wrapped by the content key of the clip key
 * `keyId` and bound to that id and to the pair's public key; base64, `WRAPPED_KEY_LENGTH` long.
 */
export async function wrapEntryPrivateKey(
  content: CryptoKey,
  pair: NewEntryKeyPair,
  keyId: string,
): Promise<string> {
  const bound = privateKeyData(keyId, pair.publicKey);
  return toBase64(await encryptBytes(content, pair.privateKey, bound));
}

/**
 * The entry private key wrapped for the clip key `keyId`, the pair of `publicKey`, to open entries
 * with (`openEntry`); not extractable. Throws under another content key, or when `wrapped` was
 * wrapped for another clip key or beside another public key: one that unwraps proves `publicKey`
 * is the key the clip key's holder made, which a write-only link's code is then made of.
 */
export async function unwrapEntryPrivateKey(
  content: CryptoKey,
  wrapped: string,
  keyId: string,
  publicKey: string,
): Promise<CryptoKey> {
  const point = pointOf(publicKey);
  const bound = privateKeyData(keyId, publicKey);
  const scalar = await decryptBytes(content, fromBase64(wrapped), bound);
  const jwk = {
    kty: "EC",
    crv: CURVE.namedCurve,
    d: toBase64url(new Uint8Array(scalar)),
    x: toBase64url(point.subarray(1, 1 + SCALAR_BYTES)),
    y: toBase64url(point.subarray(1 + SCALAR_BYTES)),
  };
  return crypto.subtle.importKey("jwk", jwk, CURVE, false, ["deriveBits"]);
}

/**
 * The key a write-only link's `secret` (`LINK_SECRET_PATTERN`) gives its holder to send by: 256
 * bits of HKDF-SHA-256, of their own use, which only the link's holder and whoever opens the
 * secret under the clip's key can make. Throws when `secret` isn't one.
 */
async function senderKey(secret: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  return new Uint8Array(await hkdfBits(fromBase64url(secret), new Uint8Array(), INFO.entrySender));
}

/**
 * The AES-256-GCM key of one entry: HKDF-SHA-256 of the secret its sender's one-time key and the
 * clip's entry key share (ECDH) and then its sender's link's key (`senderKey`), under both public
 * keys. So it is that entry's alone, only the clip's entry private key or the one-time key makes
 * it, and neither does without the link's secret: a pre-shared key beside the exchange, as
 * HPKE's (RFC 9180) PSK mode authenticates a sender.
 */
async function entryCipherKey(
  privateKey: CryptoKey,
  theirs: CryptoKey,
  oneTime: Uint8Array<ArrayBuffer>,
  clipKey: Uint8Array<ArrayBuffer>,
  sender: Uint8Array<ArrayBuffer>,
  usage: "encrypt" | "decrypt",
): Promise<CryptoKey> {
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, privateKey, 256);
  const secret = joined(new Uint8Array(shared), sender);
  const bits = await hkdfBits(secret, joined(oneTime, clipKey), INFO.entry);
  return crypto.subtle.importKey("raw", bits, "AES-GCM", false, [usage]);
}

const entryData = (keyId: string) => associatedData(SEALED.entry, [keyId]);

/**
 * `text` sealed to the entry public key `publicKey` of the clip key `keyId` as the holder of the
 * write-only link `secret` sends it: only the pair's private key opens it, with that link's
 * secret (`openEntry`), never its sender again. Base64 of a one-time public key, made for this
 * entry and forgotten, before the `encryptBytes` layout. Throws when `publicKey` isn't a P-256
 * point or `secret` isn't a link secret.
 */
export async function sealEntry(
  publicKey: string,
  text: string,
  keyId: string,
  secret: string,
): Promise<string> {
  const clipKey = pointOf(publicKey);
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  const [oneTime, theirs, sender] = await Promise.all([
    crypto.subtle.exportKey("raw", pair.publicKey).then((raw) => new Uint8Array(raw)),
    importPublicKey(clipKey),
    senderKey(secret),
  ]);
  const key = await entryCipherKey(pair.privateKey, theirs, oneTime, clipKey, sender, "encrypt");
  const sealed = await encryptBytes(key, new TextEncoder().encode(text), entryData(keyId));
  return toBase64(joined(oneTime, sealed));
}

/**
 * The text of an entry sealed to `publicKey`, the entry public key of the clip key `keyId`, by the
 * holder of the write-only link `secret`, opened with the pair's private key
 * (`unwrapEntryPrivateKey`). Throws (an `OperationError`) under another key pair, when `sealed`
 * was sealed for another clip key or changed since, or when it wasn't sealed with `secret`: by
 * another link's holder, or by one holding no link, as a server is. Throws when `secret` isn't a
 * link secret.
 */
export async function openEntry(
  privateKey: CryptoKey,
  publicKey: string,
  sealed: string,
  keyId: string,
  secret: string,
): Promise<string> {
  const bytes = fromBase64(sealed);
  const oneTime = bytes.slice(0, ENTRY_PUBLIC_KEY_BYTES);
  const [theirs, sender] = await Promise.all([importPublicKey(oneTime), senderKey(secret)]);
  const clipKey = pointOf(publicKey);
  const key = await entryCipherKey(privateKey, theirs, oneTime, clipKey, sender, "decrypt");
  const text = await decryptBytes(key, bytes.slice(ENTRY_PUBLIC_KEY_BYTES), entryData(keyId));
  return new TextDecoder().decode(text);
}

async function macKey(secret: string, usage: "sign" | "verify"): Promise<CryptoKey> {
  if (!LINK_SECRET_PATTERN.test(secret)) throw new Error("Not a link secret");
  const bits = await hkdfBits(fromBase64url(secret), new Uint8Array(), INFO.entryKeyMac);
  return crypto.subtle.importKey("raw", bits, { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

const publicKeyData = (publicKey: string, keyId: string) =>
  associatedData(SEALED.entryPublicKey, [keyId, publicKey]);

/**
 * The code a write-only link's `secret` (`LINK_SECRET_PATTERN`) makes of `publicKey`, the entry
 * public key of the clip key `keyId`: HMAC-SHA-256 under a key of its own the secret makes
 * (HKDF-SHA-256), base64. The clip keeps it with the link, for its holder to check the key it is
 * handed (`isEntryKeyOfLink`). Throws when `secret` isn't one.
 */
export async function entryKeyMac(
  secret: string,
  publicKey: string,
  keyId: string,
): Promise<string> {
  const key = await macKey(secret, "sign");
  return toBase64(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, publicKeyData(publicKey, keyId))),
  );
}

/**
 * Whether `mac` is the code the link's `secret` makes of `publicKey` for the clip key `keyId`
 * (`entryKeyMac`), compared in constant time: false for a key, or a clip key's id, the link's
 * giver never made it for. Throws when `secret` isn't a link secret.
 */
export async function isEntryKeyOfLink(
  secret: string,
  entryKey: { publicKey: string; keyId: string; mac: string },
): Promise<boolean> {
  const key = await macKey(secret, "verify");
  const data = publicKeyData(entryKey.publicKey, entryKey.keyId);
  return crypto.subtle.verify("HMAC", key, fromBase64(entryKey.mac), data);
}
