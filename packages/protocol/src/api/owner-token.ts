import { toBase64url } from "@copypaste/crypto/base64";

/** 192 bits. The creator may pick its own token; the server checks its form, not its randomness. */
const OWNER_TOKEN_BYTES = 24;
const OWNER_TOKEN = new RegExp(`^[A-Za-z0-9_-]{${Math.ceil((OWNER_TOKEN_BYTES * 4) / 3)}}$`);

/** A new secret that proves its holder created a clip. */
export function randomOwnerToken(): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(OWNER_TOKEN_BYTES)));
}

/** Whether `value` has the form of a token from `randomOwnerToken`. */
export function isOwnerToken(value: string): boolean {
  return OWNER_TOKEN.test(value);
}
