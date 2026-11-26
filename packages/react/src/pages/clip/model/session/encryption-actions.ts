import { KDF_ITERATIONS } from "#/shared/config";
import {
  deriveKey,
  importLinkKey,
  newLinkSecret,
  newSalt,
  passphraseSource,
  type SourcedKey,
} from "#/shared/crypto";
import type { ClipSession } from "./clip-session";
import { saveUnderKey } from "./save-under-key";

/** Runs a user action whose write goes through the tab's outbox (`ClipActions.actInTab`). */
type ActInTab = (fn: () => Promise<void>) => Promise<boolean>;

/** What a key "Encrypt" makes is made from: the passphrase typed, at the current count. */
const PASSPHRASE_AT_CURRENT_COUNT = passphraseSource(KDF_ITERATIONS);

/**
 * Encrypts the clip, or the clip to come, under the key `make` makes for a new salt, through the
 * tab's outbox; words typed while it runs aren't in the save, so autosave sends them next.
 * Resolves whether it did.
 */
function encryptUnder(
  session: ClipSession,
  actInTab: ActInTab,
  make: (salt: string) => Promise<Omit<SourcedKey, "salt">>,
) {
  const { state } = session;
  return actInTab(() =>
    state.encryption.whileEncrypting(() =>
      state.serialize(async () => {
        const salt = newSalt();
        const held = { ...(await make(salt)), salt };
        if (state.clip) await saveUnderKey(session, held);
        else state.setKey(held);
      }),
    ),
  );
}

/** Encrypts the clip under a key made from `passphrase` and a new salt (`encryptUnder`). */
export const encryptWithPassphrase = (
  session: ClipSession,
  actInTab: ActInTab,
  passphrase: string,
) =>
  encryptUnder(session, actInTab, async (salt) => ({
    key: await deriveKey(passphrase, salt, KDF_ITERATIONS),
    source: PASSPHRASE_AT_CURRENT_COUNT,
  }));

/**
 * Encrypts the clip under a key made from a new secret and a new salt (`encryptUnder`): a secret
 * link, whose secret the clip's link carries from now on (`#name.k1<secret>`), so a link without
 * it no longer opens the clip.
 */
export const encryptAsSecretLink = (session: ClipSession, actInTab: ActInTab) =>
  encryptUnder(session, actInTab, async (salt) => {
    const secret = newLinkSecret();
    return { key: await importLinkKey(secret, salt), source: { kind: "link", secret } };
  });

/** Turns encryption off, through the tab's outbox; resolves whether it did. */
export function turnEncryptionOff(session: ClipSession, actInTab: ActInTab) {
  const { state } = session;
  return actInTab(() =>
    state.serialize(async () => {
      if (state.clip) await saveUnderKey(session, null);
      else state.setKey(null);
    }),
  );
}
