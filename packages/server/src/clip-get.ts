import { type ClipWithFiles, uploadedFiles } from "@copypaste/db/rows";
import { clipEtag, HELD_CLIP_HEADER, parseClipEtag } from "@copypaste/protocol/api";
import { findAndRenewActiveClip, findAndRenewActiveClipOrHeldRow } from "./active-clip.ts";
import { canReadText } from "./clip-access.ts";
import { toFile, toPayload, toSealed } from "./clip-payloads.ts";
import { handle, json, notModified, refused } from "./http.ts";
import { isOwner } from "./owner-token.ts";
import { parseSlug } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Non-owners get only a sealed stub of a burn-after-read clip. Anyone else gets 304 while the
 * clip is as the If-None-Match names it (`clipEtag`), and the clip with that tag otherwise.
 */
export const getClip = handle(async (deps: ServerDeps, req: Request) => {
  const slug = parseSlug(req);
  const held = parseClipEtag(req.headers.get(HELD_CLIP_HEADER));
  if (!held) return wholeClip(req, await findAndRenewActiveClip(deps, slug));
  const found = await findAndRenewActiveClipOrHeldRow(deps, slug, held);
  if (!found?.held) return wholeClip(req, found?.clip ?? null);

  const owner = isOwner(found.clip, req);
  // First, so a stranger on a sealed clip learns nothing of its version.
  if (!canReadText(found.clip, owner)) return json({ clip: toSealed(found.clip) });
  if (held.isOwner === owner) return notModified(clipEtag(held));
  // Held as another requester (the owner token came or went): loaded whole after all.
  return wholeClip(req, await findAndRenewActiveClip(deps, slug));
});

/** The clip with its files and tag, or its sealed stub when `req` may not read its text. */
function wholeClip(req: Request, clip: ClipWithFiles | null) {
  if (!clip) throw refused("notFound");
  const owner = isOwner(clip, req);
  if (!canReadText(clip, owner)) return json({ clip: toSealed(clip) });
  const files = uploadedFiles(clip).map((f) => toFile(f));
  const etag = clipEtag({ createdAt: clip.created_at, version: clip.version, isOwner: owner });
  return json({ clip: toPayload(clip, files, owner) }, 200, { ETag: etag });
}
