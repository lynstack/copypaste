import { textFits } from "@copypaste/core/text-size";
import { siteLimits } from "#/shared/api";
import type { Message } from "#/shared/i18n";

/** Words a save would have to send in plain, or under an old key, to a clip re-keyed meanwhile. */
export class EncryptionChanged extends Error {}

/**
 * Words a save would send in plain while this tab turns encryption on, or before this session
 * takes the key it landed under; they go under that key.
 */
export class EncryptionPending extends Error {}

/**
 * Words a save would send to a clip whose text the page no longer shows (sealed for this
 * reader): they were offered to copy as it stopped showing it.
 */
export class TextNotShown extends Error {}

/**
 * A save refused as stale whose refetch left nothing to send again (`mergedAfterRefusal`): it
 * failed (offline, a server error), found the clip sealed, locked or gone, ended the session,
 * found another key, or took no version past the refused one.
 */
export class RefusalStands extends Error {}

/**
 * A change to the clip that exists, taken from a doc that took no clip yet: it can't name the
 * clip it is about (`baseCreatedAt`), so it isn't sent. A text save loads the clip and goes again
 * (`handleSaveFailure`); a change of encryption fails, said as it is.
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
