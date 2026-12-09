import { isExpired } from "@copypaste/core/expiry";
import { MAX_CLIP_LINKS_OF_A_KIND } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import type {
  AddClipLinkResult,
  ClipByLink,
  ClipLinkRow,
  RemoveClipLinkResult,
} from "@copypaste/db/queries";
import type { WholeClip, ClipWithoutText } from "@copypaste/db/rows";
import { channelSubjectOf, withLoadedFiles, withoutText } from "./clip-read-shapes.ts";
import { lockedUnderKey, moveOn, runBeforeWrite, world } from "./clip-route-state.ts";

/** The doubles of a clip's link writes, reading and recording `world` as `dbDoubles` do. */
export const linkDoubles = {
  // Like `add_clip_link_as_authorized`, in its order: gone or changed (`lockedUnderKey`, or the
  // clip burning after reading), "replayed", with the recorded link's id and the clip's links,
  // while the clip holds the record of its key, "taken" when the clip has a link of the id the
  // device chose, "missing" unless the link it replaces is one of the clip's of that kind, "full"
  // when it replaces none and the clip holds `maxLinks` of that kind, or MAX_CLIP_LINKS_OF_A_KIND
  // when fewer; "ok" gives the link under the clip's key in place of the one replaced, in its place
  // in the order given, and moves the version on, its key kept with the new link's id, with the
  // clip as it was before (`announce_on`).
  addClipLinkAsAuthorized: async (
    ...[, clip, link, maxLinks, replaces, key]: Parameters<typeof DbModule.addClipLinkAsAuthorized>
  ): Promise<AddClipLinkResult> => {
    runBeforeWrite();
    world.authorized.push({
      write: "addLink",
      burn: clip.burn_after_read,
      key,
      keyId: clip.key_id,
    });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return { status: row };
    // A clip that burns after reading holds no link, whatever the write was authorized against.
    if (row.burn_after_read) return { status: "changed" };
    const applied = key === null ? undefined : world.applied.get(key);
    if (applied?.clipId === row.id && applied.kind === "add_link") {
      const { link_id } = applied.answer as { link_id: string };
      return { status: "replayed", link_id, links: row.clip_links };
    }
    const links = row.clip_links;
    if (links.some((l) => l.link_id === link.link_id)) return { status: "taken" };
    const sameKind = (l: ClipLinkRow) => l.kind === link.kind;
    if (replaces !== null && !links.some((l) => l.link_id === replaces && sameKind(l))) {
      return { status: "missing" };
    }
    const room = Math.min(maxLinks, MAX_CLIP_LINKS_OF_A_KIND);
    if (replaces === null && links.filter(sameKind).length >= room) return { status: "full" };
    const given: ClipLinkRow = {
      link_id: link.link_id,
      kind: link.kind,
      secret: link.secret,
      key_id: row.key_id,
    };
    // In the replaced link's place in the order given, as the SQL updates its row.
    const clip_links =
      replaces === null
        ? [...links, given]
        : links.map((l) => (l.link_id === replaces ? given : l));
    const moved = moveOn(row, { clip_links });
    if (key !== null) {
      world.applied.set(key, {
        clipId: row.id,
        kind: "add_link",
        version: moved.version,
        answer: { link_id: given.link_id },
      });
    }
    world.linkTokens.set(link.token_hash, given.link_id);
    if (link.read_slot !== null) world.readSlots.set(given.link_id, link.read_slot);
    if (link.entry_key_mac !== null) world.entryKeyMacs.set(given.link_id, link.entry_key_mac);
    const announce_on = channelSubjectOf(row);
    return { status: "ok", link_id: given.link_id, links: moved.clip_links, announce_on };
  },
  // Like `remove_clip_link_as_authorized`: gone or changed (`lockedUnderKey`); "ok" takes the link
  // if the clip holds it (`taken`), moving the version on only then, with the clip as it was
  // before (`announce_on`).
  removeClipLinkAsAuthorized: async (
    ...[, clip, linkId]: Parameters<typeof DbModule.removeClipLinkAsAuthorized>
  ): Promise<RemoveClipLinkResult> => {
    runBeforeWrite();
    world.authorized.push({ write: "removeLink", burn: clip.burn_after_read, keyId: clip.key_id });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return { status: row };
    const kept = row.clip_links.filter((l) => l.link_id !== linkId);
    const announce_on = channelSubjectOf(row);
    if (kept.length === row.clip_links.length) {
      return { status: "ok", taken: false, links: kept, announce_on };
    }
    const links = moveOn(row, { clip_links: kept }).clip_links;
    return { status: "ok", taken: true, links, announce_on };
  },
  // Like `find_and_renew_clip_by_link`: the live clip whose link the token hash names, read by
  // its id, and the link with its read slot, renewed (noted in `renewedByLinks`) for a link of a
  // kind among `renewingKinds`; whole `withText`, else without its text; null for a hash no link
  // has, a link the clip no longer holds, or a clip that expired.
  findAndRenewClipByLink: async (
    ...[, tokenHash, renewingKinds, withText]: Parameters<typeof DbModule.findAndRenewClipByLink>
  ): Promise<ClipByLink<WholeClip | ClipWithoutText> | null> => {
    const clip = world.current;
    const linkId = world.linkTokens.get(tokenHash);
    const link = clip?.clip_links.find((l) => l.link_id === linkId);
    if (!clip || !link || isExpired(clip.expires_at)) return null;
    if (renewingKinds.includes(link.kind)) world.renewedByLinks.push(link.link_id);
    const read_slot = world.readSlots.get(link.link_id) ?? null;
    const whole = withLoadedFiles(clip);
    return {
      link: {
        link_id: link.link_id,
        kind: link.kind,
        read_slot,
        entry_key_mac: world.entryKeyMacs.get(link.link_id) ?? null,
      },
      clip: withText ? whole : withoutText(whole),
    };
  },
};
