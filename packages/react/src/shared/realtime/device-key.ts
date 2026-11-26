import type { DeviceKey } from "#/shared/api";
import { fromBase64url, toBase64url } from "#/shared/lib";

/** This device's key pair; the private key never leaves Web Crypto. */
export type DeviceKeyPair = { publicKey: DeviceKey; privateKey: CryptoKey };

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const;

export async function generateDeviceKey(): Promise<DeviceKeyPair> {
  const pair = await crypto.subtle.generateKey(ECDSA, false, ["sign", "verify"]);
  const { x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
  if (!x || !y) throw new Error("Couldn't read the device key");
  return { publicKey: { x, y }, privateKey: pair.privateKey };
}

/** A base64url raw (r||s) signature of `text`. */
export async function signText(privateKey: CryptoKey, text: string): Promise<string> {
  const signature = await crypto.subtle.sign(SIGN, privateKey, new TextEncoder().encode(text));
  return toBase64url(new Uint8Array(signature));
}

/** False, never a throw, for a malformed key or signature. */
export async function verifyText(
  key: CryptoKey,
  text: string,
  signature: string,
): Promise<boolean> {
  try {
    return await crypto.subtle.verify(
      SIGN,
      key,
      fromBase64url(signature),
      new TextEncoder().encode(text),
    );
  } catch {
    return false;
  }
}

/** A verifying key from a public JWK; null if it isn't a valid P-256 key. */
export async function importPublicKey(jwk: JsonWebKey): Promise<CryptoKey | null> {
  try {
    return await crypto.subtle.importKey("jwk", jwk, ECDSA, false, ["verify"]);
  } catch {
    return null;
  }
}

export function deviceKeyJwk({ x, y }: DeviceKey): JsonWebKey {
  return { kty: "EC", crv: "P-256", x, y };
}
