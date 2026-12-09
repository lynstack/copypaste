// A passphrase the app makes for a person who would otherwise type a short one: random, so its
// strength is known, and of characters that survive being read aloud or typed on a phone.

import { GENERATED_PASSPHRASE_CHARACTERS } from "@copypaste/core/limits";

/**
 * The characters a generated passphrase is made of: digits and lowercase letters without `i`, `l`,
 * `o` and `u`, which read as `1`, `0` or `v`. 32 of them, so 5 random bits pick each one evenly.
 */
export const PASSPHRASE_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** The characters between two dashes of a generated passphrase. */
const GROUP_CHARACTERS = 4;

/**
 * A new random passphrase, as "k7mq-x2pd-w9tf-h4vn-3czr": `GENERATED_PASSPHRASE_CHARACTERS`
 * characters of `PASSPHRASE_ALPHABET`, each picked evenly, in groups a dash parts.
 */
export function generatePassphrase(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(GENERATED_PASSPHRASE_CHARACTERS));
  // A byte's low 5 bits are as even as the byte: no value of 32 is likelier than another.
  const characters = Array.from(bytes, (byte) => PASSPHRASE_ALPHABET.charAt(byte & 31));
  const groups: string[] = [];
  for (let from = 0; from < characters.length; from += GROUP_CHARACTERS) {
    groups.push(characters.slice(from, from + GROUP_CHARACTERS).join(""));
  }
  return groups.join("-");
}
