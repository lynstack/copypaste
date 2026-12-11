import {
  canDo,
  type ClipAction,
  RENEWING_LINK_KINDS,
  type Requester,
} from "@copypaste/core/access";
import { DOWNLOAD_URL_TTL_SECONDS } from "@copypaste/core/limits";
import { type ClipByLink, findAndRenewClipByLink } from "@copypaste/db/queries";
import { type WholeClip, type ClipWithoutText, uploadedFiles } from "@copypaste/db/rows";
import { CLIP_LINK_HEADER, ClipLinkHeader, type LinkedClip } from "@copypaste/protocol/api";
import { signRealtimeToken } from "@copypaste/protocol/server";
import { readBudgetOf } from "./address-budget.ts";
import { signedFileUrl, toFile } from "./clip-payloads.ts";
import { hashSecret } from "./hashed-secret.ts";
import { type FileParams, handle, HttpError, json, refused } from "./http.ts";
import { channelMark, clipTopics } from "./live-sync/channel-topics.ts";
import { parseFileId, parseHeader } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

// The routes a read-only or write-only link's holder reaches the clip by: it names the link
// (`CLIP_LINK_HEADER`), never the clip's name, and is the requester its link makes it, whose
// grants `canDo` decides as it does every other requester's.

/** A clip a link's holder reaches, the link it named, and the requester its link makes it. */
type HolderRead<C> = ClipByLink<C> & { requester: Requester };

/**
 * How a link's holder reads the clip: a "load" of it whole, a use of it, which renews it when the
 * link's kind does (`RENEWING_LINK_KINDS`), as a load by its name does; or a "check" of it without
 * its text before a grant or a file's link, which renews nothing, as by its name.
 */
type LinkRead = "load" | "check";

/**
 * The clip the link `req` names reaches (`CLIP_LINK_HEADER`), found by its token's hash and read
 * by the clip's id, never its name, as `read` says. Throws 400 without the header; the same
 * `linkGone` for a token no link has, a link turned off, one of a clip that ended, and one of
 * another kind than the header says, none telling which (a load by such a token may renew the
 * clip first, its holder holding one of its links); and `deniedByLink` unless the link grants
 * `action` (`canDo`).
 */
export function requireLinkedClip(
  deps: ServerDeps,
  req: Request,
  action: ClipAction,
  read: "load",
): Promise<HolderRead<WholeClip>>;
export function requireLinkedClip(
  deps: ServerDeps,
  req: Request,
  action: ClipAction,
  read: "check",
): Promise<HolderRead<ClipWithoutText>>;
export async function requireLinkedClip(
  deps: ServerDeps,
  req: Request,
  action: ClipAction,
  read: LinkRead,
): Promise<HolderRead<WholeClip | ClipWithoutText>> {
  const named = parseHeader(req, CLIP_LINK_HEADER, ClipLinkHeader);
  if (named === null) throw new HttpError(400, `Send the ${CLIP_LINK_HEADER} header`);
  const tokenHash = hashSecret(named.token);
  const found =
    read === "load"
      ? await findAndRenewClipByLink(
          deps.db(),
          tokenHash,
          RENEWING_LINK_KINDS,
          true,
          readBudgetOf(deps, req),
        )
      : await findAndRenewClipByLink(deps.db(), tokenHash, [], false, readBudgetOf(deps, req));
  if (found === null || found.link.kind !== named.kind) throw refused("linkGone");
  const requester: Requester = { owner: false, provesKey: false, link: found.link.kind };
  const kind = { burnAfterRead: found.clip.burn_after_read, encrypted: found.clip.encrypted };
  if (!canDo(action, kind, requester)) throw refused("deniedByLink");
  return { ...found, requester };
}

/**
 * The clip a read-only link names, as its holder reads it (`LinkedClip`): never its name, its
 * creator, its settings or its key's slots, but on an encrypted clip the link's own read slot,
 * which its secret opens to the content key. Renews a clip kept while in use, an encrypted one
 * too, as reading it is using it.
 */
export const getClipByLink = handle(async (deps: ServerDeps, req: Request) => {
  const { link, clip } = await requireLinkedClip(deps, req, "readText", "load");
  const read: LinkedClip = {
    content: clip.content,
    state: clip.crdt_state,
    updates: clip.clip_updates.map((u) => u.crdt_update),
    encrypted: clip.encrypted,
    keyId: clip.key_id,
    version: clip.version,
    createdAt: clip.created_at,
    updatedAt: clip.updated_at,
    expiresAt: clip.kept_while_used ? null : clip.expires_at,
    files: uploadedFiles(clip).map((f) => toFile(f)),
    channel: channelMark(clip),
    readSlot: link.read_slot,
  };
  return json({ clip: read });
});

/**
 * A token for a read-only link's holder to follow the clip live, unseen: to watch its channel (its
 * broadcasts alone) and hear its events, sending nothing (`followLive`). The clip's read links
 * name its channels (`clipTopics`), so a token of a link turned off or replaced admits its holder
 * only to channels the devices leave once they hear of the change.
 */
export const grantRealtimeByLink = handle(async (deps: ServerDeps, req: Request) => {
  const { clip } = await requireLinkedClip(deps, req, "followLive", "check");
  const liveSync = deps.liveSync();
  if (!liveSync) throw refused("liveSyncUnavailable");
  const topics = clipTopics({ slug: clip.slug, clip }, liveSync.topicSecret());
  const issuedAt = Date.now();
  const grant = { topic: null, eventsTopic: topics.eventsTopic, watchTopic: topics.topic };
  const { token, expiresAt } = await signRealtimeToken(
    grant,
    liveSync.signingKey(),
    Math.floor(issuedAt / 1000),
  );
  return json({
    watchTopic: topics.topic,
    eventsTopic: topics.eventsTopic,
    forClip: { createdAt: clip.created_at, keyId: clip.key_id, channel: channelMark(clip) },
    token,
    expiresAt,
    issuedAt,
  });
});

/**
 * A signed download URL for a clip's file, to a link's holder that may read its files; refused
 * as `filesOff` on a host that runs without a file store.
 */
export const getFileUrlByLink = handle(async (deps: ServerDeps, req: Request, ctx: FileParams) => {
  const fileId = parseFileId((await ctx.params).fileId);
  const { clip } = await requireLinkedClip(deps, req, "readFiles", "check");
  const file = clip.clip_files.find((f) => f.id === fileId);
  if (!file?.uploaded) throw refused("fileNotFound");
  return json({ url: await signedFileUrl(deps, file.storage_path, DOWNLOAD_URL_TTL_SECONDS) });
});
