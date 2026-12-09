import {
  canDo,
  canDoWithKey,
  deniedCode,
  ownDeniedCode,
  type ClipKind,
  type RefusableAction,
  type Requester,
} from "@copypaste/core/access";
import type { ClipRow } from "@copypaste/db/rows";
import { matchesSecretHash } from "./hashed-secret.ts";
import { refused } from "./http.ts";
import { isOwner } from "./owner-token.ts";
import { parseKeyProofs } from "./request-parsing.ts";

type ClipKindRow = Pick<ClipRow, "burn_after_read" | "encrypted">;

const kindOf = (clip: ClipKindRow | null): ClipKind | null =>
  clip && { burnAfterRead: clip.burn_after_read, encrypted: clip.encrypted };

/**
 * Who `req` is to `clip` as just read (null: the name holds none): its creator when it carries
 * the owner token (`isOwner`), and proving the key of an encrypted clip when one of the proofs
 * it carries (`parseKeyProofs`) is that key's write proof, compared with its hash in constant
 * time. Throws HttpError(400) for a header not of the proofs' form, sent about an encrypted clip;
 * of an unencrypted clip, or none, the header is not read.
 */
export function requesterOf(
  clip: Pick<ClipRow, "owner_token_hash" | "write_proof_hash"> | null,
  req: Request,
): Requester {
  const stored = clip?.write_proof_hash ?? null;
  // Read only of an encrypted clip: of an unencrypted one, the proofs a device sends are ignored.
  const proofs = stored === null ? [] : parseKeyProofs(req);
  return {
    owner: clip !== null && isOwner(clip, req),
    provesKey: stored !== null && proofs.some((proof) => matchesSecretHash(proof, stored)),
  };
}

/**
 * Throws the action's 403 refusal unless `canDo` allows it: "keyRequired" when the key's proof
 * would (`deniedCode`). `clip` is null when the name has no active clip.
 */
export function assertCan(
  action: RefusableAction,
  clip: ClipKindRow | null,
  requester: Requester,
): void {
  const kind = kindOf(clip);
  if (!canDo(action, kind, requester)) throw refused(deniedCode(action, kind, requester));
}

/**
 * Throws the action's own 403 refusal (`ownDeniedCode`) unless the requester could do it were it
 * proving the clip's key (`canDoWithKey`), so the refusal never asks for the key. Tells one proving
 * none of an encrypted clip's key nothing of burning.
 */
export function assertCanWithKey(
  action: RefusableAction,
  clip: ClipKindRow | null,
  requester: Requester,
): void {
  if (!canDoWithKey(action, kindOf(clip), requester))
    throw refused(ownDeniedCode(action, requester));
}

/**
 * Whether the requester may read the clip's text without revealing it: which burns a
 * burn-after-read clip for anyone but its creator, and needs the key's proof of a clip keyed by
 * slots.
 */
export function canReadText(clip: ClipKindRow, requester: Requester) {
  return canDo("readText", kindOf(clip), requester);
}

/**
 * Whether `requester` may sync live on `clip` (`canDo`), null when the name has no active clip:
 * join its own channel, beside its events'.
 */
export function canSyncLive(clip: ClipKindRow | null, requester: Requester) {
  return canDo("liveSync", kindOf(clip), requester);
}

/**
 * The requester `req` is to `clip` (`requesterOf`), throwing unless it may do each of `actions`
 * (`assertCan`): what a retried write is checked against, as its first copy was, before it is
 * responded to from its record.
 */
export function requireRequesterWhoCan(
  clip: ClipKindRow & Pick<ClipRow, "owner_token_hash" | "write_proof_hash">,
  req: Request,
  ...actions: RefusableAction[]
): Requester {
  const requester = requesterOf(clip, req);
  for (const action of actions) assertCan(action, clip, requester);
  return requester;
}
