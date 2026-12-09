import { MAX_CLIP_LINKS_OF_A_KIND, maxLinksOfKind } from "@copypaste/core/limits";
import { linkFitsClip } from "@copypaste/protocol/api";
import type * as SharedApi from "#/shared/api";
import { serverAnnounce } from "./fake-realtime";
import type { fakeServer } from "./fake-server";
import { holdLinks, world } from "./fake-world";

/**
 * Gives the clip `clip` the links `links`, as a write of its links does: moves its version on, and
 * its channels with its read links (`channelMarkOf`), and tells its devices on the channels they
 * were on (`removeClipLink`, `addClipLink`).
 */
export function writeLinks(clip: SharedApi.ClipPayload, links: SharedApi.ClipLink[]) {
  world.clip = { ...clip, version: clip.version + 1 };
  holdLinks(links);
  serverAnnounce({ event: "changed", payload: {} }, clip);
}

/**
 * The link calls of the clip API, backed by `world.links`: as the server answers each
 * (`clip-links.ts`, `add_clip_link_as_authorized`), each authorized by the action table
 * (`manageLinks`, `readLinks`), carried out once per key, and announced to the clip's devices.
 * `loseAnswerIfAsked` drops a link given's response once a test asks (`world.loseNextAnswer`).
 */
export function fakeLinks(
  server: ReturnType<typeof fakeServer>,
  loseAnswerIfAsked: () => void,
  ApiError: typeof SharedApi.ApiError,
) {
  const { current, refuse, assertSameClip, assertCan, once, carriedOut } = server;
  const authorized = (action: Parameters<typeof assertCan>[0], ref?: SharedApi.ClipRef) => {
    const clip = current();
    if (ref) assertSameClip(ref);
    assertCan(action);
    return clip;
  };
  return {
    // Answers with the links as they are when it is asked, held while `linksGate` is set.
    links: async () => {
      if (world.failLinks) throw new ApiError(0, "offline");
      authorized("readLinks");
      const listed = world.links;
      if (world.linksGate) await world.linksGate;
      return { links: listed };
    },
    addLink: (
      ref: SharedApi.ClipRef,
      body: SharedApi.AddClipLinkRequest,
      { idempotencyKey }: { idempotencyKey: string },
    ) =>
      once(
        idempotencyKey,
        ["add_link"],
        async () => {
          const clip = authorized("manageLinks", ref);
          // As the route: the link in the clip's form.
          if (!linkFitsClip(clip.encrypted, body)) throw refuse("encryption");
          // As `add_clip_link_as_authorized`, in its order: the id chosen, the link replaced, then
          // the room, which a link in place of another never needs.
          if (world.links.some((l) => l.linkId === body.linkId)) throw refuse("linkTaken");
          const sameKind = (l: SharedApi.ClipLink) => l.kind === body.kind;
          const replaced = world.links.find((l) => l.linkId === body.replaces);
          if (body.replaces !== null && !(replaced && sameKind(replaced)))
            throw refuse("linksChanged");
          const room = Math.min(
            maxLinksOfKind(world.siteLimits, body.kind),
            MAX_CLIP_LINKS_OF_A_KIND,
          );
          if (body.replaces === null && world.links.filter(sameKind).length >= room)
            throw refuse("linksFull");
          const { linkId } = body;
          const keyId = clip.encrypted ? clip.keyId : null;
          if (body.readSlot !== null) world.readSlots.set(linkId, body.readSlot);
          if (body.entryKeyMac !== null) world.entryKeyMacs.set(linkId, body.entryKeyMac);
          const given = { linkId, kind: body.kind, secret: body.secret, keyId };
          // In the replaced link's place in the order given, as the SQL updates its row.
          writeLinks(
            clip,
            body.replaces === null
              ? [...world.links, given]
              : world.links.map((l) => (l.linkId === body.replaces ? given : l)),
          );
          carriedOut(idempotencyKey, { kind: "add_link", createdAt: clip.createdAt, linkId });
          loseAnswerIfAsked();
          return { linkId, links: world.links };
        },
        ({ createdAt, linkId }) =>
          world.clip?.createdAt === createdAt ? { linkId, links: world.links } : null,
      ),
    removeLink: async (ref: SharedApi.ClipRef, linkId: string) => {
      const clip = authorized("manageLinks", ref);
      const kept = world.links.filter((l) => l.linkId !== linkId);
      if (kept.length < world.links.length) writeLinks(clip, kept);
      return { links: world.links };
    },
  };
}
