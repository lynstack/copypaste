/**
 * PBKDF2-SHA-256 iterations a passphrase's slot key is derived with (OWASP's advice for that
 * hash); the database allows only it, and no count for a link's slot (`KEY_KINDS`). Each slot
 * stores its count, so raising it later leaves older slots readable.
 */
export const KDF_ITERATIONS = 600_000;

/** How long a clip's key stays on a device that was asked to remember it. */
export const REMEMBERED_KEY_DAYS = 7;

/**
 * How a key slot's key is made: from a passphrase, by PBKDF2 at `KDF_ITERATIONS`, or from the
 * secret its link carries (`#name.k1<secret>`), by HKDF. The database allows only these.
 */
export const KEY_KINDS = ["passphrase", "link"] as const;
export type KeyKind = (typeof KEY_KINDS)[number];
