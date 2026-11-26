import { KDF_ITERATIONS } from "@copypaste/core/limits";
import type * as CipherModule from "@copypaste/crypto/cipher";
import type * as LinkKeyModule from "@copypaste/crypto/link-key";
import type { SaveClipRequest } from "@copypaste/protocol/api";
import { keyFieldsOf, type KeyLock } from "./key-lock.ts";

/** What a new clip is made of, as a person picks it. */
export type NewClipInputs = {
  text: string;
  /** The passphrase it is encrypted with; null or empty, it goes plain but for `linkSecret`. */
  passphrase: string | null;
  /**
   * The secret of the secret link it is encrypted under (`#name.k1<secret>`), in place of a
   * passphrase; null or left out: none.
   */
  linkSecret?: string | null;
  burnAfterRead: boolean;
  /** Its lifetime in minutes; null keeps it while in use; undefined, the site's default. */
  ttlMinutes: number | null | undefined;
};

/** A new clip's create, with the key, salt and lock its text was sealed under (null: plain). */
export type NewClipRequest = {
  body: SaveClipRequest;
  key: CryptoKey | null;
  salt: string | null;
  lock: KeyLock | null;
};

/**
 * How a new clip's create is made from words typed in one go, with `cipher` and the key check
 * `sealKeyCheck` seals (`Sealing.newClipRequest`): the home page's and the CLI's. The clip page
 * builds its own, as it seals its doc's CRDT state under the key its tab holds.
 */
export function newClipRequester(
  cipher: Pick<typeof CipherModule, "deriveKey" | "newSalt" | "encryptText"> &
    Pick<typeof LinkKeyModule, "importLinkKey">,
  sealKeyCheck: (key: CryptoKey) => Promise<string>,
) {
  /** A new salt's key and lock, from `linkSecret`, else `passphrase`; null: a plain clip. */
  async function newKeyFor(inputs: NewClipInputs) {
    const { passphrase, linkSecret } = inputs;
    if (linkSecret) {
      const lock: KeyLock = { kind: "link", salt: cipher.newSalt() };
      return { key: await cipher.importLinkKey(linkSecret, lock.salt), lock };
    }
    if (!passphrase) return null;
    const lock: KeyLock = {
      kind: "passphrase",
      salt: cipher.newSalt(),
      kdfIterations: KDF_ITERATIONS,
    };
    return { key: await cipher.deriveKey(passphrase, lock.salt, KDF_ITERATIONS), lock };
  }

  /**
   * The create of a clip holding `inputs.text`: sealed under a key made from its link's secret, or
   * else its passphrase (`KDF_ITERATIONS`), and a new salt, named as such, with its key check; or
   * plain without one. Made only while the name is free (`createOnly`).
   */
  return async function newClipRequest(inputs: NewClipInputs): Promise<NewClipRequest> {
    const made = await newKeyFor(inputs);
    const key = made?.key ?? null;
    const lock = made?.lock ?? null;
    const salt = lock?.salt ?? null;
    const body: SaveClipRequest = {
      content: key ? await cipher.encryptText(key, inputs.text) : inputs.text,
      encrypted: !!key,
      salt,
      keyCheck: key ? await sealKeyCheck(key) : null,
      ...(lock ? keyFieldsOf(lock) : {}),
      burnAfterRead: inputs.burnAfterRead,
      // None asked: the server gives the site's default.
      ...(inputs.ttlMinutes === undefined ? {} : { ttlMinutes: inputs.ttlMinutes }),
      createOnly: true,
    };
    return { body, key, salt, lock };
  };
}
