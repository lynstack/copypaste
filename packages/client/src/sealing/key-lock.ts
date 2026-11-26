import type { ClipMeta, SaveClipRequest } from "@copypaste/protocol/api";

/**
 * How an encrypted clip's key is made again, as the server names it: from a passphrase, by
 * PBKDF2 with its salt and count, or from the secret its link carries, by HKDF with its salt.
 */
export type KeyLock =
  { kind: "passphrase"; salt: string; kdfIterations: number } | { kind: "link"; salt: string };

/** What an answer names of a clip's key. */
type ClipKey = Pick<ClipMeta, "encrypted" | "salt" | "keyKind" | "kdfIterations">;

/**
 * The lock of `clip`'s key; null for a plain clip. Throws for an encrypted clip whose answer
 * doesn't name its key whole, which a server never sends (`ClipSealed` names it so).
 */
export function keyLockOf(clip: ClipKey & { encrypted: true }): KeyLock;
export function keyLockOf(clip: ClipKey): KeyLock | null;
export function keyLockOf(clip: ClipKey): KeyLock | null {
  if (!clip.encrypted) return null;
  const { salt, keyKind, kdfIterations } = clip;
  if (salt !== null && keyKind === "link") return { kind: "link", salt };
  if (salt !== null && keyKind === "passphrase" && kdfIterations !== null) {
    return { kind: "passphrase", salt, kdfIterations };
  }
  throw new Error("The server named no whole key for an encrypted clip");
}

/** How an answer names the clip whose key `lock` opens: what `keyLockOf` reads back. */
export function clipKeyOf(lock: KeyLock): ClipKey & { encrypted: true } {
  const { salt } = lock;
  switch (lock.kind) {
    case "passphrase":
      return { encrypted: true, salt, keyKind: "passphrase", kdfIterations: lock.kdfIterations };
    case "link":
      return { encrypted: true, salt, keyKind: "link", kdfIterations: null };
  }
}

/** How a save names the key `lock` opens: its kind, and a passphrase's count. */
export function keyFieldsOf(lock: KeyLock): Pick<SaveClipRequest, "keyKind" | "kdfIterations"> {
  switch (lock.kind) {
    case "passphrase":
      return { keyKind: "passphrase", kdfIterations: lock.kdfIterations };
    case "link":
      return { keyKind: "link" };
  }
}
