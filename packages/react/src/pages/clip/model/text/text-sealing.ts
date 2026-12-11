import { sealText, type SealedText } from "#/entities/clip";
import { ApiError } from "#/shared/api";
import type { HeldKey } from "#/shared/crypto";
import type { TextToSave } from "./clip-text.types";
import { EncryptionChanged, EncryptionPending, TextNotShown } from "./save-errors";
import type { ClipState } from "../session/clip-state";
import type { KeptBack } from "../session/encryption-changes";

/** The error a save of text held back throws, by why (`KeptBack`). */
const KEPT_BACK_ERROR: Record<KeptBack, () => Error> = {
  changed: () => new EncryptionChanged(),
  unshown: () => new TextNotShown(),
  pending: () => new EncryptionPending(),
};

/**
 * Throws rather than let text sealed under `key`, whose key id is `keyId`, leave for the clip, as
 * `keptBack` says.
 */
export function assertMayLeave(state: ClipState, key: CryptoKey | null, keyId: string | null) {
  const kept = state.encryption.keptBack(key, keyId);
  if (kept) throw KEPT_BACK_ERROR[kept]();
}

/**
 * Text sealed for the clip, and the key it was sealed under (null: unencrypted), whose slots
 * and proof a create sends.
 */
export type SealedForClip = SealedText & { held: HeldKey | null };

/**
 * `sent` encrypted with `held`, or unencrypted for none, without asking `keptBack`: for a save
 * that holds no text (an empty start) or a change of key, which `keptBack` would refuse until it
 * commits. With the key it was sealed under. For any other save of the text: `sealForClip`.
 */
export async function sealWithoutKeptBack(
  held: HeldKey | null,
  sent: TextToSave,
): Promise<SealedForClip> {
  return { ...(await sealText(held, sent)), held };
}

/**
 * `sent` as it may be sent, encrypted with the tab's key or unencrypted for an unencrypted clip,
 * with the key the server must find and the key it was sealed under (`sealWithoutKeptBack`). The
 * key is read once: it may change while encrypting. Throws rather than send it under another key
 * (`assertMayLeave`).
 */
export async function sealForClip(state: ClipState, sent: TextToSave): Promise<SealedForClip> {
  const held = state.heldKey;
  assertMayLeave(state, held?.key ?? null, held?.keyId ?? null);
  return sealWithoutKeptBack(held, sent);
}

/**
 * Sends `sealed` by `send`, and once more without its CRDT state when the server refuses it over a
 * limit: the state may be past the cap of a site whose limits this tab doesn't know, or knew before
 * they changed (`maxCrdtStateBytes`), and the text alone may fit. Returns the response with the
 * text as the server took it; throws the last refusal, of the text itself when both were refused.
 */
export async function sendWithinStateCap<S extends SealedText, T>(
  sealed: S,
  send: (sealed: S) => Promise<T>,
): Promise<{ res: T; sealed: S }> {
  try {
    return { res: await send(sealed), sealed };
  } catch (err) {
    const overLimit = err instanceof ApiError && err.code === "tooLarge";
    if (!overLimit || sealed.state === undefined) throw err;
    const alone = { ...sealed, state: undefined, snapshot: undefined };
    return { res: await send(alone), sealed: alone };
  }
}
