// The secret a secret link carries (`#name.k1<secret>`), never sent to the server: it opens the
// clip's link slot (`linkSlotKeys`, `clip-keys`).

import { toBase64url } from "./base64.ts";

/** The secret's size: 128 bits, out of reach of a search even offline against its slot. */
export const LINK_SECRET_BYTES = 16;

/** A new random secret, base64url (`LINK_SECRET_PATTERN`). */
export function newLinkSecret(): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(LINK_SECRET_BYTES)));
}
