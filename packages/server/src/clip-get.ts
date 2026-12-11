import type { Requester } from "@copypaste/core/access";
import { type ClipMetaRow, type WholeClip, uploadedFiles } from "@copypaste/db/rows";
import { clipEtag, HELD_CLIP_HEADER, parseClipEtag } from "@copypaste/protocol/api";
import { findAndRenewActiveClip, findAndRenewActiveClipOrHeldRow } from "./active-clip.ts";
import { canReadText, requesterOf } from "./clip-access.ts";
import { toFile, toLocked, toPayload, toSealed } from "./clip-payloads.ts";
import { handle, json, notModified, refused } from "./http.ts";
import { parseSlug, sentKeyProofHashes } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Returns an encrypted clip's locked form to a request proving none of its key, its creator's
 * too (`ClipLocked`: its slots to open it with, no ciphertext), and a burn-after-read clip's seal
 * to anyone else but its creator (`ClipSealed`). Anyone else gets 304 while the clip is as the
 * If-None-Match names it (`clipEtag`), and the clip with that tag otherwise. Renews a clip kept
 * while in use, an encrypted one only for a request proving its key (`sentKeyProofHashes`).
 */
export const getClip = handle(async (deps: ServerDeps, req: Request) => {
  const slug = parseSlug(req);
  const held = parseClipEtag(req.headers.get(HELD_CLIP_HEADER));
  const renewedBy = { proofHashes: sentKeyProofHashes(req) };
  if (!held) return wholeClip(req, await findAndRenewActiveClip(deps, req, slug, renewedBy));
  const found = await findAndRenewActiveClipOrHeldRow(deps, req, slug, held, renewedBy);
  if (!found?.held) return wholeClip(req, found?.clip ?? null);

  const requester = requesterOf(found.clip, req);
  // First: a 304 is only for a requester who may read the clip, as the clip it holds.
  if (!answeredWhole(found.clip, requester)) return json({ clip: withheld(found.clip, requester) });
  if (held.isOwner === requester.owner) return notModified(clipEtag(held));
  // Held as another requester (the owner token came or went): loaded whole after all.
  return wholeClip(req, await findAndRenewActiveClip(deps, req, slug, renewedBy));
});

/** Whether a GET returns the clip whole, rather than sealed: whether `requester` may read it. */
const answeredWhole = (clip: ClipMetaRow, requester: Requester) => canReadText(clip, requester);

/**
 * What a requester who may not read the clip's text gets instead: its locked form when proving
 * none of an encrypted clip's key, else its seal.
 */
function withheld(clip: ClipMetaRow, requester: Requester) {
  const { key_id: keyId } = clip;
  return keyId !== null && !requester.provesKey
    ? toLocked({ ...clip, key_id: keyId })
    : toSealed(clip);
}

/** The clip with its files and tag, or what `withheld` returns when `req` may not read its text. */
function wholeClip(req: Request, clip: WholeClip | null) {
  if (!clip) throw refused("notFound");
  const requester = requesterOf(clip, req);
  const owner = requester.owner;
  if (!answeredWhole(clip, requester)) return json({ clip: withheld(clip, requester) });
  const files = uploadedFiles(clip).map((f) => toFile(f));
  const etag = clipEtag({ createdAt: clip.created_at, version: clip.version, isOwner: owner });
  return json({ clip: toPayload(clip, files, owner) }, 200, { ETag: etag });
}
