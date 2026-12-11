import { maxLinksOfKind } from "@copypaste/core/limits";
import {
  addClipLinkAsAuthorized,
  removeClipLinkAsAuthorized,
  type AppliedRequest,
  type ClipLinkRow,
  type NewClipLink as NewLinkRow,
} from "@copypaste/db/queries";
import {
  type ClipLink,
  type ClipRef,
  type NewClipLink,
  IDEMPOTENCY_KEY_HEADER,
  linkFitsClip,
} from "@copypaste/protocol/api";
import { findActiveClipWithoutText, requireActiveClipWithoutText } from "./active-clip.ts";
import { announce } from "./announce.ts";
import { assertCan, requireRequesterWhoCan, requesterOf } from "./clip-access.ts";
import { CHANGED, changeFreshClip } from "./fresh-clip.ts";
import { hashSecret } from "./hashed-secret.ts";
import { handle, HttpError, json, type LinkParams, refused } from "./http.ts";
import { once } from "./idempotency.ts";
import {
  parseAddLinkBody,
  parseClipRef,
  parseLinkId,
  parseSlug,
  readJson,
} from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/** A clip's links as a device holding its name reads them. */
export const toLinks = (rows: readonly ClipLinkRow[]): ClipLink[] =>
  rows.map((row) => ({
    linkId: row.link_id,
    kind: row.kind,
    secret: row.secret,
    keyId: row.key_id,
  }));

/**
 * The link `applied` gave, answered again with the clip's links as they are now, while the name
 * holds the clip it was given on and `req` may still manage its links; null otherwise, so the copy
 * is handled as new.
 */
async function replayAddedLink(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  applied: AppliedRequest,
): Promise<Response | null> {
  const clip = await findActiveClipWithoutText(deps, req, ref.slug);
  if (clip?.id !== applied.clipId) return null;
  requireRequesterWhoCan(clip, req, "manageLinks");
  const { link_id: linkId } = applied.answer as { link_id: string };
  return json({ linkId, links: toLinks(clip.clip_links) });
}

/**
 * The row of a link a device gives, alone or with a rekey: the id it chose, its token kept only
 * hashed, its read slot and its code of the entry public key, as the clip keeps a link.
 */
export const linkRowOf = (link: NewClipLink): NewLinkRow => ({
  link_id: link.linkId,
  kind: link.kind,
  token_hash: hashSecret(link.token),
  secret: link.secret,
  read_slot: link.readSlot,
  entry_key_mac: link.entryKeyMac,
});

/**
 * Gives the clip a read-only or write-only link (`AddClipLinkRequest`), in place of one of its
 * links when the body names one, its creator alone (`manageLinks`), and tells its devices to load
 * it. Carried out once per `Idempotency-Key`, which it requires (400 without one): a retry, or a
 * copy that finds the link given by its first copy, gets that link's id and the clip's links as
 * they are now.
 */
export const addClipLink = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  const body = parseAddLinkBody(await readJson(req));
  const link = linkRowOf(body);
  return once(
    deps,
    req,
    ["add_link"],
    async (idempotencyKey) => {
      // Its token is unique: a copy sent again with no key would meet its own first copy's link.
      if (idempotencyKey === null)
        throw new HttpError(400, `Send an ${IDEMPOTENCY_KEY_HEADER} header`);
      const { outcome } = await changeFreshClip(deps, req, ref, "manageLinks", async (clip) => {
        if (!linkFitsClip(clip.key_id !== null, body)) throw refused("encryption");
        const maxLinks = maxLinksOfKind(deps.siteLimits(), body.kind);
        const result = await addClipLinkAsAuthorized(
          deps.db(),
          clip,
          link,
          maxLinks,
          body.replaces,
          idempotencyKey,
        );
        switch (result.status) {
          case "ok":
          // A copy of this request gave the link first: answered with that copy's link.
          case "replayed":
            return result;
          case "changed":
            return CHANGED;
          case "gone":
            throw refused("notFound");
          case "taken":
            throw refused("linkTaken");
          case "missing":
            throw refused("linksChanged");
          case "full":
            throw refused("linksFull");
        }
      });
      if (outcome.status === "ok")
        announce(deps, ref.slug, outcome.announce_on, { event: "changed", payload: {} });
      return json({ linkId: outcome.link_id, links: toLinks(outcome.links) });
    },
    (applied) => replayAddedLink(deps, req, ref, applied),
  );
});

/**
 * Turns off the clip's link `linkId`, its creator alone (`manageLinks`), and tells its devices to
 * load it when it held the link. Done when the link is already off, so a retry needs no record.
 */
export const removeClipLink = handle(async (deps: ServerDeps, req: Request, ctx: LinkParams) => {
  const ref = parseClipRef(req);
  const linkId = parseLinkId((await ctx.params).linkId);
  const { outcome } = await changeFreshClip(deps, req, ref, "manageLinks", async (clip) => {
    const result = await removeClipLinkAsAuthorized(deps.db(), clip, linkId);
    if (result.status === "ok") return result;
    if (result.status === "changed") return CHANGED;
    throw refused("notFound");
  });
  if (outcome.taken) {
    announce(deps, ref.slug, outcome.announce_on, { event: "changed", payload: {} });
  }
  return json({ links: toLinks(outcome.links) });
});

/**
 * The clip's links, to one that may list them (`readLinks`), as what a reader sees beside its
 * text: their secrets as the clip keeps them, sealed under an encrypted clip's key, so only one
 * opening the clip can give a link again.
 */
export const listClipLinks = handle(async (deps: ServerDeps, req: Request) => {
  const clip = await requireActiveClipWithoutText(deps, req, parseSlug(req));
  assertCan("readLinks", clip, requesterOf(clip, req));
  return json({ links: toLinks(clip.clip_links) });
});
