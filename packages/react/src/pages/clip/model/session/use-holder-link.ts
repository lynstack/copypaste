"use client";

import { maxLinksOfKind } from "@copypaste/core/limits";
import { useEffect, useState } from "react";
import {
  entryKeys,
  holderLinkPath,
  linkedKeyOf,
  linkKeys,
  SENDING_LINK_KINDS,
  type ClipKey,
  type HeldLink,
  type LinkKind,
} from "#/entities/clip";
import { api, sendUntilAnswered, useSiteLimits, type ClipLink, type ClipRef } from "#/shared/api";
import { pagePath } from "#/shared/config";
import type { Message } from "#/shared/i18n";
import { errorMessage } from "#/shared/lib";

/** One of a clip's links as its panel shows it: its id, and its full link to copy. */
export type ShownLink = { linkId: string; url: string };

/**
 * A clip's read-only or write-only links of a kind as its panel shows them: loading, each of them
 * in the order given (none: off), or the clip's links that couldn't load.
 */
export type HolderLinkState =
  { phase: "loading" } | { phase: "shown"; links: ShownLink[] } | { phase: "failed" };

/** The full link of `kind` carrying `held`, on this site. */
function holderLinkUrl(kind: LinkKind, held: HeldLink): string {
  const link = pagePath(holderLinkPath(kind, held));
  return typeof window === "undefined" ? link : `${window.location.origin}${link}`;
}

/**
 * What the server last answered this tab of the clip's links (`holds`: whether one is of the kind),
 * and the version the tab held the clip at then: a link write moves it on, which the answer
 * doesn't name, so the answer is newer than the clip's own `links` until the tab loads past `at`.
 */
type HeardLinks = { at: number; holds: boolean };

const heardOf = (links: readonly ClipLink[], kind: LinkKind, at: number): HeardLinks => ({
  at,
  holds: links.some((l) => l.kind === kind),
});

/**
 * The state the clip's links make of its links of `kind`: each of that kind under the clip's key
 * `keyId` (null: unencrypted), in the order given, its secret opened under `held`, the key the tab
 * holds, and its link saying whether the clip is encrypted; failed when any of them doesn't open
 * under it.
 */
async function stateOf(
  links: readonly ClipLink[],
  kind: LinkKind,
  keyId: string | null,
  held: ClipKey | null,
): Promise<HolderLinkState> {
  const ofKind = links.filter((l) => l.kind === kind && l.keyId === keyId);
  const shown = await Promise.all(
    ofKind.map(async (link) => {
      const carried = await linkKeys.heldLinkOf(held, link);
      return carried && { linkId: link.linkId, url: holderLinkUrl(kind, carried) };
    }),
  );
  return shown.every((link): link is ShownLink => link !== null)
    ? { phase: "shown", links: shown }
    : { phase: "failed" };
}

/**
 * The clip `clip`'s links of `kind`, loaded while `shown`, again each time the clip's version
 * moves (another device gave or turned one off) and after a write is refused, with whether the
 * clip has room for another (`room`, under the site's `maxLinksOfKind`) and how its creator gives
 * one, gives a new one in place of one (the old one stops working) or turns one off. On an
 * encrypted clip each link is made and opened under `held`, the clip key the tab holds. Each
 * resolves whether it was done, `error` saying why not; a write whose response is lost is sent
 * again unchanged until the server answers it for good.
 */
export function useHolderLink(
  kind: LinkKind,
  clip: (ClipRef & { version: number; keyId: string | null }) | null,
  held: ClipKey | null,
  shown: boolean,
) {
  const [state, setState] = useState<HolderLinkState>({ phase: "loading" });
  const [heard, setHeard] = useState<HeardLinks | null>(null);
  const [error, setError] = useState<Message | null>(null);
  // Counts the writes refused, each of which loads the links again: a refusal can say the list
  // this tab shows is no longer the clip's (another device gave or turned one off).
  const [refusals, setRefusals] = useState(0);
  const limits = useSiteLimits();
  const maxLinks = limits ? maxLinksOfKind(limits, kind) : null;
  /**
   * Runs `write`, sent over the clip at version `at`, taking the clip's links it answers with;
   * resolves whether it was done.
   */
  const settle = async (
    at: number,
    write: () => Promise<{ links: ClipLink[] }>,
  ): Promise<boolean> => {
    setError(null);
    try {
      const { links } = await write();
      setState(await stateOf(links, kind, clip?.keyId ?? null, held));
      setHeard(heardOf(links, kind, at));
      return true;
    } catch (err) {
      setError(() => errorMessage(err));
      setRefusals((n) => n + 1);
      return false;
    }
  };
  const slug = clip?.slug ?? null;
  const version = clip?.version ?? null;
  const keyId = clip?.keyId ?? null;

  useEffect(() => {
    if (!shown || slug === null || version === null) return;
    let current = true;
    api
      .links(slug)
      .then(async ({ links }) => {
        const next = await stateOf(links, kind, keyId, held);
        if (!current) return;
        setState(next);
        setHeard(heardOf(links, kind, version));
      })
      // A list shown stays, as it was last loaded, rather than give way to a failed reload.
      .catch(
        () => current && setState((was) => (was.phase === "shown" ? was : { phase: "failed" })),
      );
    return () => {
      current = false;
    };
  }, [shown, kind, slug, version, keyId, held, refusals]);

  /**
   * Gives a link of `kind`, in place of `replaces` when named. A link its holder sends by, of an
   * encrypted clip, is given with the clip's entry public key only once this device proved that
   * key the clip key's own (`ownPublicKey`): its code is never made of a key a response named.
   */
  const give = async (replaces: string | null): Promise<boolean> => {
    if (!clip) return false;
    return settle(clip.version, async () => {
      const sends = SENDING_LINK_KINDS.includes(kind) && held !== null && clip.keyId !== null;
      const entryPublicKey = sends
        ? await entryKeys.ownPublicKey(held, (await api.entries(clip.slug)).entryKey)
        : null;
      const { link } = await linkKeys.newLink(kind, linkedKeyOf(held, clip, entryPublicKey));
      const body = { ...link, replaces };
      return sendUntilAnswered((idempotencyKey) => api.addLink(clip, body, { idempotencyKey }));
    });
  };

  return {
    state,
    error,
    /** The links of `kind` the site lets the clip hold; null until the site's limits are known. */
    maxLinks,
    /**
     * Whether the clip holds fewer links of `kind` than the site lets it, as last loaded; false
     * while they load or couldn't. Giving one past it is the server's to refuse (`linksFull`).
     */
    // Every site lets a clip hold one; past it, until its limit is known, the server refuses.
    room: state.phase === "shown" && state.links.length < (maxLinks ?? 1),
    /**
     * Whether the clip holds a link of `kind`: as this tab's own link writes and loads of its
     * links answered, while the clip is at the version they were taken at; past it, as the clip's
     * `links` say, which a load of the clip took.
     */
    holds: (links: readonly { kind: LinkKind }[], at: number) =>
      heard !== null && heard.at === at ? heard.holds : links.some((l) => l.kind === kind),
    give: () => give(null),
    /** Gives a new link in place of the clip's link `linkId`, which stops working. */
    giveAnew: (linkId: string) => give(linkId),
    /** Turns off the clip's link `linkId`. */
    turnOff: async (linkId: string): Promise<boolean> => {
      if (!clip) return false;
      return settle(clip.version, () => sendUntilAnswered(() => api.removeLink(clip, linkId)));
    },
  };
}
