/**
 * The fewest characters a passphrase has before a screen stops calling it short: what NIST
 * SP 800-63B-4 requires of a password that is the only thing guarding what it opens, as a
 * passphrase is of its slot, which anyone with the clip's name can try offline.
 */
export const PASSPHRASE_ADVISED_CHARACTERS = 15;

/**
 * The characters of a passphrase the app generates (`generatePassphrase` in `@copypaste/crypto`),
 * its dashes aside: at 5 bits each, 100 bits, out of reach of a search even offline.
 */
export const GENERATED_PASSPHRASE_CHARACTERS = 20;

/**
 * Whether `passphrase` has fewer characters (Unicode code points) than
 * `PASSPHRASE_ADVISED_CHARACTERS`; true of an empty one. False says nothing of its strength: a
 * long passphrase of common words is guessed too.
 */
export function isShortPassphrase(passphrase: string): boolean {
  return [...passphrase].length < PASSPHRASE_ADVISED_CHARACTERS;
}
