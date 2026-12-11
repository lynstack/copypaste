import type { Requester } from "@copypaste/core/access";
import {
  maxStoredCrdtStateBytes,
  sealedBase64Bytes,
  type SiteLimits,
} from "@copypaste/core/limits";
import { textFits } from "@copypaste/core/text-size";
import type { ClipCatchUpRow, ClipWithoutText } from "@copypaste/db/rows";
import { changesBurnAlone, type SaveClipBody } from "@copypaste/protocol/api";
import { assertCan, canReadText } from "./clip-access.ts";
import { toCatchUp } from "./clip-payloads.ts";
import { refused } from "./http.ts";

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
  body: Pick<SaveClipBody, "baseCreatedAt" | "expectKeyId">,
  requester: Requester,
) {
  const readable =
    clip !== null &&
    canReadText(clip, requester) &&
    body.baseCreatedAt === clip.created_at &&
    body.expectKeyId === clip.key_id;
  const catchUp = readable ? toCatchUp(clip) : undefined;
  return refused("stale", catchUp ? { catchUp } : {});
}

/**
 * Throws if this update isn't allowed against the clip's current state. Returns "behind" when it
 * would replace text the clip has moved past: the caller refuses it with what the device lacks
 * to catch up (`refusedAsBehind`), which `existing`, read without text, doesn't hold.
 */
export function checkUpdate(
  existing: ClipWithoutText,
  body: SaveClipBody,
  requester: Requester,
): "behind" | undefined {
  // First, so a stranger on a sealed clip learns nothing of its version or key. A change of
  // burn-after-read alone is that change, which the creator may make without the key's proof.
  assertCan(changesBurnAlone(body) ? "changeBurn" : "edit", existing, requester);
  const savesText = body.content !== undefined || body.update !== undefined;
  // Asked for on a clip since deleted: the text sent is stale, so the sender's device merges what
  // is there now.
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
  // The clip's key id is null exactly when it is unencrypted (`clips_key_id_iff_encrypted`).
  if (body.expectKeyId !== undefined && body.expectKeyId !== existing.key_id) {
    throw refused("encryption");
  }
  // Every change counts (`burn_version`), so only the creator may send one, its value new or not.
  if (body.burnAfterRead !== undefined) assertCan("changeBurn", existing, requester);
  // Chosen over a burn-after-read setting changed since: the device shows the clip as it is now.
  const burnBase = body.baseBurnVersion;
  if (burnBase !== undefined && burnBase !== existing.burn_version) {
    throw refused("settingChanged");
  }
  return undefined;
}

/**
 * Holds the text a write brings, and the CRDT state with it, to this site's limits: the schema
 * took both up to any site's most. The text's limit is on the plaintext, so `content` is checked
 * as the plaintext, or as its ciphertext once the clip's encryption is known. Does nothing for a
 * write without text, which brings no state.
 */
export function assertTextFits(
  { content, state }: Pick<SaveClipBody, "content" | "state">,
  encrypted: boolean,
  limits: SiteLimits,
) {
  if (content === undefined) return;
  const fits = encrypted
    ? content.length <= sealedBase64Bytes(limits.maxTextBytes)
    : textFits(content, limits.maxTextBytes);
  if (!fits) throw refused("tooLarge");
  if (state !== undefined && state.length > maxStoredCrdtStateBytes(limits)) {
    throw refused("tooLarge");
  }
}
