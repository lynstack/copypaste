import { textFits } from "@copypaste/core/text-size";
import { ApiError, siteLimits } from "#/shared/api";
import type { Message } from "#/shared/i18n";

/** Text a save would send unencrypted, or under an old key, to a clip re-keyed meanwhile. */
export class EncryptionChanged extends Error {}

/**
 * Whether the server refused `err`'s write for the key it was made under: the clip is under
 * another key now ("encryption"), or under one the write doesn't prove ("keyRequired"), which
 * it was keyed with meanwhile. Either way the clip's encryption changed since the tab saw it.
 */
export const refusedForItsKey = (err: unknown): err is ApiError =>
  err instanceof ApiError && (err.code === "encryption" || err.code === "keyRequired");

/**
 * Text a save would send unencrypted while this tab turns encryption on, or before this session
 * takes the key that encryption committed under; it is sent under that key.
 */
export class EncryptionPending extends Error {}

/**
 * Text a save would send to a clip whose text the page no longer shows (sealed for this
 * reader): it was offered to copy as the page stopped showing it.
 */
export class TextNotShown extends Error {}

/**
 * A save refused as stale whose refetch left nothing to save again (`mergedAfterRefusal`): it
 * failed (offline, a server error), found the clip sealed, locked or gone, ended the session,
 * found another key, or took no version past the refused one.
 */
export class RefusalStands extends Error {}

/**
 * A change to the clip that exists, taken from a doc that took no clip yet: it can't name the
 * clip it is about (`baseCreatedAt`), so it isn't sent. A text save loads the clip, then saves
 * again (`handleSaveFailure`); a change of encryption fails, said as it is.
 */
export class NoClipTaken extends Error {}

/** Text over the site's limit, `maxBytes`: the server would refuse it, so it isn't sent. */
export class TextTooLarge extends Error {
  constructor(readonly maxBytes: number) {
    super(`Text over ${maxBytes} bytes`);
  }
}

/**
 * Throws TextTooLarge for `text` over the site's limit as the tab's record holds it; sends on
 * while it holds none, as the server then decides.
 */
export function assertTextFits(text: string) {
  const limits = siteLimits.get();
  if (limits && !textFits(text, limits.maxTextBytes)) throw new TextTooLarge(limits.maxTextBytes);
}

export const ENCRYPTION_CHANGED: Message = (m) => m.clip.unsaved.encryptionChanged;

export const CREATED_ELSEWHERE: Message = (m) => m.clip.unsaved.createdElsewhere;

export const FILES_CREATED_ELSEWHERE: Message = (m) => m.clip.unsaved.filesCreatedElsewhere;
