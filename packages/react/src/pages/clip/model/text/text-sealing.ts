import { type KeyLock, sealText, type SealedText } from "#/entities/clip";
import { lockOf, type SourcedKey } from "#/shared/crypto";
import type { TextToSave } from "./clip-text.types";
import { EncryptionChanged, EncryptionPending, TextNotShown } from "./save-errors";
import type { ClipState } from "../session/clip-state";
import type { KeptBack } from "../session/encryption-changes";

/** The error a save of words kept back throws, by why (`KeptBack`). */
const KEPT_BACK_ERROR: Record<KeptBack, () => Error> = {
  changed: () => new EncryptionChanged(),
  unshown: () => new TextNotShown(),
  pending: () => new EncryptionPending(),
};

/**
 * Throws rather than let words sealed under `key`, whose salt is `salt`, leave for the clip, as
 * `keptBack` says.
 */
export function assertMayLeave(state: ClipState, key: CryptoKey | null, salt: string | null) {
  const kept = state.encryption.keptBack(key, salt);
  if (kept) throw KEPT_BACK_ERROR[kept]();
}

/** Text sealed for the clip, and the lock of the key it was sealed under (null: plain). */
export type SealedForClip = SealedText & { lock: KeyLock | null };

/**
 * `sent` encrypted with `held`, or plain for none, without asking `keptBack`: for text that holds
 * no words (an empty start) or a change of key, which `keptBack` would refuse until it lands.
 * With the lock of its key, and its key check with `options.keyCheck`. Words: `sealForClip`.
 */
export async function sealWithoutKeptBack(
  held: SourcedKey | null,
  sent: TextToSave,
  options: { keyCheck?: boolean } = {},
): Promise<SealedForClip> {
  const sealed = await sealText(held?.key ?? null, held?.salt ?? null, sent, options);
  return { ...sealed, lock: held && lockOf(held.salt, held.source) };
}

/**
 * `sent` as it may be sent, encrypted with the tab's key or plain for a plain clip, with the key
 * the server must find, its lock, and its key check with `options.keyCheck`
 * (`sealWithoutKeptBack`). The key is read once: it may change while encrypting. Throws rather
 * than send it under another key (`assertMayLeave`).
 */
export async function sealForClip(
  state: ClipState,
  sent: TextToSave,
  options: { keyCheck?: boolean } = {},
): Promise<SealedForClip> {
  const held = state.sourcedKey;
  assertMayLeave(state, held?.key ?? null, held?.salt ?? null);
  return sealWithoutKeptBack(held, sent, options);
}
