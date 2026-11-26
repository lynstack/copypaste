import { keyChangeBlockedByFiles } from "@copypaste/core/files";
import type { ClipCatchUpRow, ClipWithoutText } from "@copypaste/db/rows";
import type { SaveClipBody } from "@copypaste/protocol/api";
import { assertCan, canReadText } from "./clip-access.ts";
import { toCatchUp } from "./clip-payloads.ts";
import { HttpError, refused } from "./http.ts";

/**
 * Whether a whole save over `baseVersion` may replace `clip`'s text: still at it, or one past it
 * by this device's own save in flight beside it (`besideSaveId`) that stored a state. Appends
 * hold the same rule in `append_clip_update_as_authorized`; both are tested on
 * `@copypaste/protocol/cases`.
 */
function isBasedOn(
  clip: Pick<ClipWithoutText, "version" | "last_save_id" | "has_crdt_state">,
  baseVersion: number,
  besideSaveId: string | undefined,
) {
  if (baseVersion === clip.version) return true;
  return (
    besideSaveId !== undefined &&
    clip.last_save_id === besideSaveId &&
    clip.has_crdt_state &&
    clip.version === baseVersion + 1
  );
}

/**
 * A text save over a version `clip` has moved past, refused as stale, with what the device lacks
 * to catch up (`toCatchUp`) when it may read the text, of this clip, under the key it saves with;
 * with nothing to catch up from once the clip is gone (`clip` null).
 */
export function refusedAsBehind(
  clip: ClipCatchUpRow | null,
  body: Pick<SaveClipBody, "baseCreatedAt" | "expectSalt">,
  owner: boolean,
) {
  const readable =
    clip !== null &&
    canReadText(clip, owner) &&
    body.baseCreatedAt === clip.created_at &&
    body.expectSalt === clip.salt;
  const catchUp = readable ? toCatchUp(clip) : undefined;
  return refused("stale", catchUp ? { catchUp } : {});
}

/**
 * Whether `body` changes `existing`'s key: turns encryption on or off, sends another salt, or
 * names another way the key is made (its kind). Only such a body, which needs the creator and
 * new content (`checkUpdate`), sets a key check, or how the key is made.
 */
export function changesKey(
  existing: Pick<ClipWithoutText, "encrypted" | "salt" | "key_kind">,
  body: Pick<SaveClipBody, "encrypted" | "salt" | "keyKind">,
): boolean {
  const changingEncryption = body.encrypted !== undefined && body.encrypted !== existing.encrypted;
  const changingSalt = body.salt !== undefined && body.salt !== existing.salt;
  // A passphrase's count follows its kind: one count is allowed (`KDF_ITERATIONS`).
  const changingKind = body.encrypted === true && body.keyKind !== existing.key_kind;
  return changingEncryption || changingSalt || changingKind;
}

/**
 * Throws if this update isn't allowed against the clip's current state. Returns "behind" when it
 * would replace text the clip has moved past: the caller refuses it with what the device lacks
 * to catch up (`refusedAsBehind`), which `existing`, read without text, doesn't hold.
 */
export function checkUpdate(
  existing: ClipWithoutText,
  body: SaveClipBody,
  owner: boolean,
): "behind" | undefined {
  // First, so a stranger on a sealed clip learns nothing of its version or key.
  assertCan("edit", existing, owner);
  const savesText = body.content !== undefined || body.update !== undefined;
  // Asked for on a clip since deleted: words are stale, so their device merges what is there now.
  if (body.baseCreatedAt !== undefined && body.baseCreatedAt !== existing.created_at) {
    throw refused(savesText ? "stale" : "replaced");
  }
  // The change is conditional on this version too, so newer text can't slip in before it. An
  // update merges with whatever was saved since, so it needs none.
  const appends = body.update !== undefined;
  const { baseVersion } = body;
  if (
    !appends &&
    baseVersion !== undefined &&
    !isBasedOn(existing, baseVersion, body.besideSaveId)
  ) {
    return "behind";
  }
  // The clip's salt is null exactly when it is plain (`clips_salt_iff_encrypted`).
  if (body.expectSalt !== undefined && body.expectSalt !== existing.salt) {
    throw refused("encryption");
  }
  // Every change counts (`burn_version`), so only the creator may send one, its value new or not.
  if (body.burnAfterRead !== undefined) assertCan("changeBurn", existing, owner);
  // Chosen over a burn-after-read setting changed since: the device shows the clip as it is now.
  const burnBase = body.baseBurnVersion;
  if (burnBase !== undefined && burnBase !== existing.burn_version) {
    throw refused("settingChanged");
  }

  // Otherwise anyone with the link could strip encryption or swap the salt, locking out editors.
  if (changesKey(existing, body)) {
    assertCan("changeEncryption", existing, owner);
    // A new key makes the stored text and files unreadable unless they are replaced with it.
    if (body.content === undefined) {
      throw new HttpError(400, "Content is required when changing encryption");
    }
    if (keyChangeBlockedByFiles(existing.clip_files)) {
      throw refused("filesBlockEncryption");
    }
  }
  return undefined;
}
