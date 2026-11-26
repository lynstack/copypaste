import type { KeyLock } from "@copypaste/client/sealing";

/**
 * What a clip's key was made from, beside its salt: a passphrase, by PBKDF2 at its count, or the
 * secret a secret link carries (`#name.k1<secret>`), by HKDF. Held in memory alone: the secret is
 * never stored, as a passphrase never is.
 */
export type KeySource =
  { kind: "passphrase"; kdfIterations: number } | { kind: "link"; secret: string };

/** A clip's key, the salt it was made with, and what it was made from. */
export type SourcedKey = { key: CryptoKey; salt: string; source: KeySource };

/** The lock a key made from `source` under `salt` opens again (`KeyLock`): never its secret. */
export function lockOf(salt: string, source: KeySource): KeyLock {
  switch (source.kind) {
    case "passphrase":
      return { kind: "passphrase", salt, kdfIterations: source.kdfIterations };
    case "link":
      return { kind: "link", salt };
  }
}

/** What a key derived from a passphrase at `kdfIterations` is made from. */
export const passphraseSource = (kdfIterations: number): KeySource => ({
  kind: "passphrase",
  kdfIterations,
});

/** The secret of a secret link `source` names; null for a passphrase's key or none. */
export const linkSecretOf = (source: KeySource | null) =>
  source?.kind === "link" ? source.secret : null;
